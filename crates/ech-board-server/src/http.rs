use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use actix_multipart::form::bytes::Bytes as MultipartBytes;
use actix_multipart::form::tempfile::TempFile;
use actix_multipart::form::text::Text;
use actix_multipart::form::{MultipartForm, MultipartFormConfig};
use actix_web::http::header;
use actix_web::{web, HttpRequest, HttpResponse};
use bcs::{from_bytes, to_bytes};
use futures_util::future::try_join_all;
use futures_util::stream::{self, StreamExt as _, TryStreamExt as _};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use tokio::time::{self, MissedTickBehavior};
use tracing::Instrument;

use ech_board_entity::{Entity, Stored};
use ech_board_program::component::bans::Ban;
use ech_board_program::context::{ServerContext, UserRequests};
use ech_board_program::entity::{
    Board, BoardCounters, BoardKey, BoardPage, Forum, ForumPage, Page, PostPage, Thread,
    ThreadMeta, ThreadPage,
};
use ech_board_program::error::ForumError;
use ech_board_program::types::{Esid, Hash};
use ech_db_protocol::error::Reject;
use ech_db_protocol::id::Txid;
use ech_db_protocol::value::{Author, Tx, UserPart};

use crate::assets;
use crate::content::{self, Key, Kind};
use crate::db::DbError;
use crate::error::DomainError;
use crate::forum::{Query, Submission};
use crate::post_context::{AiSource, ArtSource, GenerationSource, PostContext};
use crate::postpart;
use crate::realtime::App;
use crate::resources::PageResources;
use crate::timing::{self, Timer};

const CONTENT_TYPE: &str = "application/octet-stream";
const HISTORY_LIMIT: u32 = 64;
const TRANSACTIONS_LIMIT: usize = 256;
const TRANSACTIONS_CONCURRENCY: usize = 16;
const BODY_LIMIT: usize = 200 * 1024 * 1024;

pub fn routes(config: &mut web::ServiceConfig) {
    config
        .app_data(web::PayloadConfig::new(BODY_LIMIT))
        .app_data(MultipartFormConfig::default().total_limit(BODY_LIMIT))
        .route("/health", web::get().to(health))
        .route("/api/root", web::get().to(root_info))
        .route("/sse/forum/{id}", web::get().to(sse_forum))
        .route("/sse/thread/{id}", web::get().to(sse_thread))
        .route("/sse/board/{id}", web::get().to(sse_board))
        .route("/api/submit", web::post().to(submit_user))
        .service(
            web::resource("/api/query")
                .wrap(actix_web::middleware::from_fn(timing::middleware))
                .route(web::post().to(query_user)),
        )
        .route(
            "/api/debug/entity/{namespace}/{id}",
            web::get().to(debug_entity),
        )
        .route(
            "/api/debug/history/{namespace}/{id}",
            web::get().to(debug_history),
        )
        .route("/api/history/author/{esid}", web::get().to(author_history))
        .route("/api/history/transactions", web::get().to(transaction_history))
        .route("/api/transactions", web::post().to(transactions))
        .route("/api/content", web::post().to(assets::content_put))
        .route("/api/media", web::post().to(assets::media_put))
        .service(
            web::resource("/content/forum/{hash}")
                .route(web::get().to(assets::forum_content_get))
                .route(web::head().to(assets::forum_content_get)),
        )
        .service(
            web::resource("/content/{board}/{hash}")
                .route(web::get().to(assets::content_get))
                .route(web::head().to(assets::content_get)),
        )
        .service(
            web::resource("/content/{board}/{thread}/{hash}")
                .route(web::get().to(assets::content_get))
                .route(web::head().to(assets::content_get)),
        )
        .service(
            web::resource("/content/{board}/{thread}/{post}/{hash}")
                .route(web::get().to(assets::content_get))
                .route(web::head().to(assets::content_get)),
        );
}

#[derive(Serialize, Deserialize)]
pub struct Signed {
    pub user: UserPart,
    pub decryptions: Vec<Esid>,
}

#[derive(MultipartForm)]
struct SubmitForm {
    signed: Vec<MultipartBytes>,
    blob: Vec<TempFile>,
    trip: Vec<Text<String>>,
}

#[derive(Deserialize)]
struct History {
    before: Option<u64>,
    limit: u32,
}

#[derive(Deserialize)]
struct AuthorHistory {
    from: Option<String>,
    limit: u32,
}

#[derive(Deserialize)]
struct TransactionHistory {
    from: Option<String>,
}

async fn health() -> &'static str {
    "ok"
}

async fn root_info(app: web::Data<App>) -> web::Json<serde_json::Value> {
    web::Json(connection_info(&app))
}

fn connection_info(app: &App) -> serde_json::Value {
    serde_json::json!({
        "root": app.forum.root().to_string(),
        "program": app.forum.program().to_string(),
    })
}

const THREAD_BOARD_EVENTS: &[&str] = &[
    "board.set_reactions",
    "board.add_moderator",
    "board.remove_moderator",
    "board.ban",
    "board.unban",
    "thread.ban",
    "thread.unban",
];

const THREAD_FORUM_EVENTS: &[&str] = &[
    "forum.add_moderator",
    "forum.remove_moderator",
    "forum.set_title",
    "forum.ban",
    "forum.unban",
];

enum Subscription {
    Forum,
    Thread { thread: [u8; 32], board: [u8; 32] },
    Board { board: [u8; 32] },
}

async fn sse_forum(
    app: web::Data<App>,
    id: web::Path<String>,
) -> Result<HttpResponse, DomainError> {
    parse_public(&id)?;
    Ok(events(&app, Subscription::Forum))
}

async fn sse_thread(
    app: web::Data<App>,
    id: web::Path<String>,
) -> Result<HttpResponse, DomainError> {
    let thread = parse_public(&id)?;
    let record = app
        .forum
        .call("debug.entity", to_bytes(&("thread".to_string(), thread))?)
        .await?;
    let entity: Entity<Thread> = from_bytes(&record)?;
    let board = Board::id(&BoardKey {
        slug: entity.key.board.clone(),
    });
    Ok(events(&app, Subscription::Thread { thread, board }))
}

async fn sse_board(
    app: web::Data<App>,
    id: web::Path<String>,
) -> Result<HttpResponse, DomainError> {
    let board = parse_public(&id)?;
    Ok(events(&app, Subscription::Board { board }))
}

fn events(app: &App, subscription: Subscription) -> HttpResponse {
    let receiver = app.hub.subscribe();
    let period = Duration::from_secs(15);
    let mut heartbeat = time::interval_at(time::Instant::now() + period, period);
    heartbeat.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let body = stream::unfold(
        (receiver, subscription, heartbeat),
        |(mut receiver, subscription, mut heartbeat)| async move {
            let chunk = loop {
                tokio::select! {
                    _ = heartbeat.tick() => break web::Bytes::from_static(b": heartbeat\n\n"),
                    event = receiver.recv() => match event {
                        Ok(event) => {
                            if !visible(&subscription, &event) {
                                continue;
                            }
                            let data = serde_json::to_string(&event).ok()?;
                            break web::Bytes::from(format!("event: append\ndata: {data}\n\n"));
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => return None,
                        Err(broadcast::error::RecvError::Closed) => return None,
                    }
                }
            };
            Some((
                Ok::<web::Bytes, actix_web::Error>(chunk),
                (receiver, subscription, heartbeat),
            ))
        },
    );
    let ready = format!(
        "retry: 100\nevent: ready\ndata: {}\n\n",
        connection_info(app)
    );
    let head =
        stream::once(async move { Ok::<web::Bytes, actix_web::Error>(web::Bytes::from(ready)) });
    HttpResponse::Ok()
        .insert_header((header::CONTENT_TYPE, "text/event-stream"))
        .insert_header((header::CACHE_CONTROL, "no-cache"))
        .streaming(head.chain(body))
}

fn visible(subscription: &Subscription, event: &crate::realtime::Event) -> bool {
    let name = event.function.as_str();
    match subscription {
        Subscription::Forum => name.starts_with("forum."),
        Subscription::Thread { thread, board } => {
            if event.thread == hex_of(thread) {
                return true;
            }
            if event.board == hex_of(board) && THREAD_BOARD_EVENTS.contains(&name) {
                return true;
            }
            THREAD_FORUM_EVENTS.contains(&name)
        }
        Subscription::Board { board } => {
            if event.board == hex_of(board) {
                return true;
            }
            THREAD_FORUM_EVENTS.contains(&name)
        }
    }
}

fn require_user(signed: &Signed) -> Result<(), DomainError> {
    match signed.user.author {
        Author::User { .. } => Ok(()),
        Author::Server => Err(DomainError::BadRequest(
            "server author is only accepted on the admin port".to_string(),
        )),
    }
}

async fn submit_user(
    app: web::Data<App>,
    req: HttpRequest,
    form: MultipartForm<SubmitForm>,
) -> Result<HttpResponse, DomainError> {
    let signed = decode_signed(&form.signed)?;
    for entry in &signed {
        require_user(entry)?;
    }
    submit_core(app, req, form, signed).await
}

async fn submit_admin(
    app: web::Data<App>,
    req: HttpRequest,
    form: MultipartForm<SubmitForm>,
) -> Result<HttpResponse, DomainError> {
    let signed = decode_signed(&form.signed)?;
    submit_core(app, req, form, signed).await
}

fn decode_signed(parts: &[MultipartBytes]) -> Result<Vec<Signed>, DomainError> {
    parts
        .iter()
        .map(|part| from_bytes(&part.data).map_err(Into::into))
        .collect()
}

async fn submit_core(
    app: web::Data<App>,
    req: HttpRequest,
    form: MultipartForm<SubmitForm>,
    signed: Vec<Signed>,
) -> Result<HttpResponse, DomainError> {
    let started = Instant::now();
    if signed.is_empty() {
        return Err(DomainError::BadRequest("empty batch".to_string()));
    }
    if !form.trip.is_empty() && form.trip.len() != signed.len() {
        return Err(DomainError::BadRequest(
            "tripcode count does not match the batch".to_string(),
        ));
    }
    let geo_country = client_ip(&req)
        .and_then(|ip| app.geo.country(ip))
        .unwrap_or(0);
    let mut users = Vec::with_capacity(signed.len());
    let mut requests = Vec::with_capacity(signed.len());
    let mut submissions = Vec::with_capacity(signed.len());
    for (index, signed) in signed.into_iter().enumerate() {
        let request = UserRequests::decode(&signed.user.ctx)
            .map_err(|_| DomainError::BadRequest("invalid user requests".to_string()))?;
        if (request.art || request.ai) && !postpart::creates_post(&signed.user.call.function) {
            return Err(DomainError::BadRequest(
                "art is only allowed when creating a post".to_string(),
            ));
        }
        let raw_trip = form
            .trip
            .get(index)
            .map(|trip| trip.0.as_str())
            .filter(|trip| !trip.is_empty());
        let trip = match (raw_trip, request.trip) {
            (Some(raw), true) => Some(app.trips.compute(raw)?),
            (None, false) => None,
            (Some(_), false) => {
                return Err(DomainError::BadRequest(
                    "tripcode password without a tripcode request".to_string(),
                ))
            }
            (None, true) => {
                return Err(DomainError::BadRequest(
                    "tripcode requested without a password".to_string(),
                ))
            }
        };
        requests.push(request);
        users.push(signed.user.clone());
        submissions.push(Submission {
            user: signed.user,
            decryptions: signed.decryptions,
            country: request.geo.then_some(geo_country),
            trip,
            art: None,
            ai: None,
        });
    }
    let content = submit_content(&app, &form.blob, &users, &requests).await;
    let content_ms = started.elapsed().as_secs_f64() * 1000.0;
    let inputs = match content {
        Ok(inputs) => inputs,
        Err(error) => {
            tracing::warn!(%error, content_ms, "submit content rejected");
            return Err(error);
        }
    };
    let generation_started = Instant::now();
    for (index, source) in inputs.into_iter().enumerate() {
        let Some(source) = source else {
            continue;
        };
        let txid = app.forum.txid(&submissions[index].user)?;
        if let Some(record) = app.forum.lookup(txid).await? {
            let context = ServerContext::decode(&record.tx.server.ctx)
                .map_err(|error| DomainError::Internal(error.to_string()))?;
            submissions[index].art = context.art;
            submissions[index].ai = context.ai;
            continue;
        }
        let (allowed, forbidden) = match &source {
            GenerationSource::Art(_) => (
                app.forum
                    .art_allowed(&users[index].call.function, &users[index].call.args)
                    .await?,
                ForumError::ArtForbidden,
            ),
            GenerationSource::Ai(_) => (
                app.forum
                    .ai_allowed(&users[index].call.function, &users[index].call.args)
                    .await?,
                ForumError::AiForbidden,
            ),
        };
        if !allowed {
            return Err(DomainError::Db(DbError::Reject(Reject::Application {
                bytes: to_bytes(&forbidden)?,
            })));
        }
        match source {
            GenerationSource::Art(source) => {
                let input = PostContext::new(&app.forum, &app.content, source.forum)
                    .art(
                        &source.text,
                        source.media,
                        app.art.max_images(),
                        app.art.context_tokens(),
                    )
                    .await?;
                let bytes = app.art.generate(&input.prompt, &input.images).await?;
                let hash = content::hash(&bytes);
                app.content
                    .upload_bytes(Key::new(Kind::Media, hash), bytes)
                    .await?;
                submissions[index].art = Some(hash);
            }
            GenerationSource::Ai(source) => {
                let input = PostContext::new(&app.forum, &app.content, source.forum)
                    .ai(
                        &source.text,
                        source.media,
                        app.ai.max_images(),
                        app.ai.max_context_tokens(),
                    )
                    .await?;
                let bytes = app.ai.generate(&input.prompt, &input.images).await?;
                let hash = content::hash(&bytes);
                app.content
                    .upload_bytes(Key::new(Kind::Plaintext, hash), bytes)
                    .await?;
                submissions[index].ai = Some(hash);
            }
        }
    }
    let generation_ms = generation_started.elapsed().as_secs_f64() * 1000.0;
    let transaction_started = Instant::now();
    let outputs = app.forum.append(submissions).await;
    let transaction_ms = transaction_started.elapsed().as_secs_f64() * 1000.0;
    let outputs = match outputs {
        Ok(outputs) => outputs,
        Err(error) => {
            tracing::warn!(%error, content_ms, transaction_ms, "submit rejected");
            return Err(error);
        }
    };
    let total_ms = started.elapsed().as_secs_f64() * 1000.0;
    if total_ms >= 500.0 {
        tracing::info!(
            transactions = outputs.len(),
            content_ms,
            generation_ms,
            transaction_ms,
            total_ms,
            "slow submit"
        );
    }
    let results: Vec<Vec<u8>> = outputs.into_iter().map(|output| output.result).collect();
    Ok(HttpResponse::Ok()
        .content_type(CONTENT_TYPE)
        .insert_header((
            "Server-Timing",
            format!(
                "content;dur={content_ms:.2}, generation;dur={generation_ms:.2}, transaction;dur={transaction_ms:.2}, total;dur={total_ms:.2}"
            ),
        ))
        .body(to_bytes(&results)?))
}

async fn submit_content(
    app: &App,
    blobs: &[TempFile],
    users: &[UserPart],
    requests: &[UserRequests],
) -> Result<Vec<Option<GenerationSource>>, DomainError> {
    let expected: Vec<_> = users
        .iter()
        .map(|user| postpart::expected(&user.call.function, &user.call.args))
        .collect();
    let mut received = std::collections::BTreeSet::new();
    let mut uploads = Vec::new();
    for part in blobs {
        let path = part.file.path().to_path_buf();
        let hash = content::hash_file(&path).await?;
        let mut matched = false;
        for entry in &expected {
            for key in &entry.keys {
                if key.hash != hash {
                    continue;
                }
                matched = true;
                if received.insert(*key) {
                    uploads.push((*key, path.clone()));
                }
            }
        }
        if !matched {
            return Err(DomainError::BadRequest("unexpected content".to_string()));
        }
    }
    try_join_all(
        uploads
            .into_iter()
            .map(|(key, path)| async move { app.content.upload_file(key, &path).await }),
    )
    .await?;
    for entry in &expected {
        for key in &entry.keys {
            let key = *key;
            if received.contains(&key) {
                continue;
            }
            if !app.content.upload_exists(key).await? {
                return Err(DomainError::BadRequest("missing content".to_string()));
            }
        }
    }
    let forum = if requests.iter().any(|request| request.art || request.ai) {
        Some(*app.forum.root().as_array())
    } else {
        None
    };
    let mut inputs = expected.iter().map(|_| None).collect::<Vec<_>>();
    for (index, entry) in expected.iter().enumerate() {
        if !postpart::creates_post(&users[index].call.function) {
            continue;
        }
        let text = entry.keys.iter().find(|key| key.kind == Kind::Text);
        let bytes = match text {
            Some(key) => Some(app.content.get(*key).await?),
            None => None,
        };
        let requested = match &bytes {
            Some(bytes) => postpart::requests_postcount(bytes)?,
            None => false,
        };
        if requested != requests[index].postcount {
            return Err(DomainError::BadRequest(
                "postcount request does not match the post text".to_string(),
            ));
        }
        let requested = match &bytes {
            Some(bytes) => postpart::art(bytes)?,
            None => false,
        };
        if requested != requests[index].art {
            return Err(DomainError::BadRequest(
                "art request does not match the post text".to_string(),
            ));
        }
        let requested = match &bytes {
            Some(bytes) => postpart::ai(bytes)?,
            None => false,
        };
        if requested != requests[index].ai {
            return Err(DomainError::BadRequest(
                "ai request does not match the post text".to_string(),
            ));
        }
        if requests[index].art && requests[index].ai {
            return Err(DomainError::BadRequest(
                "art and ai in one post are not allowed".to_string(),
            ));
        }
        if requests[index].art {
            let bytes = bytes
                .ok_or_else(|| DomainError::BadRequest("art requires post text".to_string()))?;
            let function = &users[index].call.function;
            let args = &users[index].call.args;
            let media = postpart::media_hashes(function, args)
                .ok_or_else(|| DomainError::BadRequest("invalid art call".to_string()))??;
            let forum = forum
                .ok_or_else(|| DomainError::Internal("art forum id is missing".to_string()))?;
            inputs[index] = Some(GenerationSource::Art(ArtSource {
                text: bytes,
                media,
                forum,
            }));
        } else if requests[index].ai {
            let text = bytes
                .ok_or_else(|| DomainError::BadRequest("ai requires post text".to_string()))?;
            let function = &users[index].call.function;
            let args = &users[index].call.args;
            let media = postpart::media_hashes(function, args)
                .ok_or_else(|| DomainError::BadRequest("invalid ai call".to_string()))??;
            let forum =
                forum.ok_or_else(|| DomainError::Internal("ai forum id is missing".to_string()))?;
            inputs[index] = Some(GenerationSource::Ai(AiSource { text, media, forum }));
        }
    }
    Ok(inputs)
}

async fn query_user(app: web::Data<App>, body: web::Bytes) -> Result<HttpResponse, DomainError> {
    let batch: Vec<Signed> = from_bytes(&body)?;
    for signed in &batch {
        require_user(signed)?;
    }
    query_core(app, batch).await
}

async fn query_admin(app: web::Data<App>, body: web::Bytes) -> Result<HttpResponse, DomainError> {
    let batch: Vec<Signed> = from_bytes(&body)?;
    query_core(app, batch).await
}

#[tracing::instrument(target = "latency", level = "debug", name = "query.batch", skip_all,
    fields(queries = tracing::field::Empty))]
async fn query_core(app: web::Data<App>, batch: Vec<Signed>) -> Result<HttpResponse, DomainError> {
    let _handler = Timer::new("board_handler");
    tracing::Span::current().record("queries", batch.len());
    let batch_wait = Timer::new("board_batch");
    let mut functions = Vec::with_capacity(batch.len());
    let mut queries = Vec::with_capacity(batch.len());
    for signed in batch {
        functions.push(signed.user.call.function.clone());
        queries.push(Query {
            user: signed.user,
            decryptions: signed.decryptions,
        });
    }
    let outputs = app.forum.query(queries).await?;
    drop(batch_wait);
    let pages = functions
        .into_iter()
        .zip(outputs)
        .enumerate()
        .map(|(index, (function, output))| {
            let app = app.get_ref();
            async move {
                let _page = Timer::new("page");
                let (result, timings) = timing::collect(hydrate(app, &function, output.result)).await;
                for metric in timings.header().split(", ") {
                    timing::extra(format!("q{index}_{metric}"));
                }
                result
            }
        });
    let results = try_join_all(pages).await?;
    let _encode = Timer::new("board_encode");
    let body = tracing::debug_span!(target: "latency", "query.encode_batch")
        .in_scope(|| to_bytes(&results))?;
    Ok(HttpResponse::Ok().content_type(CONTENT_TYPE).body(body))
}

#[tracing::instrument(target = "latency", level = "debug", name = "query.hydrate", skip_all)]
async fn hydrate(app: &App, function: &str, result: Vec<u8>) -> Result<Vec<u8>, DomainError> {
    let _hydrate = Timer::new("hydrate");
    match function {
        "forum.meta" => view::<Entity<Forum>>(app, &result).await,
        "board.meta" => view::<Entity<Board>>(app, &result).await,
        "thread.meta" => view::<ThreadMeta>(app, &result).await,
        "forum.page" => view::<ForumPage>(app, &result).await,
        "board.page" | "board.by_id" => view::<BoardPage>(app, &result).await,
        "thread.page" | "thread.by_number" | "thread.by_id" => {
            view::<ThreadPage>(app, &result).await
        }
        "post.get" => view::<PostPage>(app, &result).await,
        "forum.ban_list" | "board.ban_list" | "thread.ban_list" => {
            let bans: Vec<Ban> = from_bytes(&result)?;
            loaded(app, bans, BTreeMap::new(), BTreeMap::new()).await
        }
        _ => Ok(result),
    }
}

async fn view<T>(app: &App, result: &[u8]) -> Result<Vec<u8>, DomainError>
where
    T: PageResources + serde::de::DeserializeOwned + Serialize,
{
    let decode = Timer::new("page_decode");
    let page: Page<T> =
        tracing::debug_span!(target: "latency", "query.decode_page", bytes = result.len())
            .in_scope(|| from_bytes(result))?;
    drop(decode);
    let threads = page.threads.into_iter().collect();
    let transactions = page.transactions.into_iter().collect();
    loaded(app, page.view, threads, transactions).await
}

async fn loaded<T>(
    app: &App,
    view: T,
    threads: BTreeMap<Hash, Vec<u8>>,
    transactions: BTreeMap<Hash, Tx>,
) -> Result<Vec<u8>, DomainError>
where
    T: PageResources + Serialize,
{
    let load = Timer::new("resources");
    let resources = view.resources();
    let loaded = resources
        .load_page(&app.content, &threads, &transactions, view)
        .instrument(tracing::debug_span!(target: "latency", "query.resources"))
        .await?;
    drop(load);
    let _encode = Timer::new("page_encode");
    Ok(tracing::debug_span!(target: "latency", "query.encode_page")
        .in_scope(|| to_bytes(&loaded))?)
}

async fn debug_entity(
    app: web::Data<App>,
    path: web::Path<(String, String)>,
) -> Result<HttpResponse, DomainError> {
    let (namespace, id) = path.into_inner();
    let id = parse_public(&id)?;
    let result = app
        .forum
        .call("debug.entity", to_bytes(&(namespace, id))?)
        .await?;
    Ok(encoded(&result))
}

async fn debug_history(
    app: web::Data<App>,
    path: web::Path<(String, String)>,
    query: web::Query<History>,
) -> Result<HttpResponse, DomainError> {
    if query.limit == 0 || query.limit > HISTORY_LIMIT {
        return Err(DomainError::BadRequest(format!(
            "limit must be between 1 and {HISTORY_LIMIT}"
        )));
    }
    let (namespace, id) = path.into_inner();
    let id = parse_public(&id)?;
    let result = app
        .forum
        .call(
            "debug.history",
            to_bytes(&(namespace, id, query.before, query.limit))?,
        )
        .await?;
    Ok(encoded(&result))
}

async fn author_history(
    app: web::Data<App>,
    path: web::Path<String>,
    query: web::Query<AuthorHistory>,
) -> Result<HttpResponse, DomainError> {
    if query.limit == 0 || query.limit >= HISTORY_LIMIT {
        return Err(DomainError::BadRequest(format!(
            "limit must be between 1 and {}",
            HISTORY_LIMIT - 1
        )));
    }
    let esid = parse_esid(&path)?;
    let from = query.from.as_deref().map(str::parse::<Txid>).transpose()?;
    let page = app.forum.author_history(&esid, from, query.limit).await?;
    Ok(encoded(&to_bytes(&page)?))
}

async fn transaction_history(
    app: web::Data<App>,
    query: web::Query<TransactionHistory>,
) -> Result<HttpResponse, DomainError> {
    let from = query.from.as_deref().map(str::parse::<Txid>).transpose()?;
    let page = app.forum.transaction_history(from).await?;
    Ok(encoded(&to_bytes(&page)?))
}

async fn transactions(app: web::Data<App>, body: web::Bytes) -> Result<HttpResponse, DomainError> {
    let txids: Vec<Txid> = from_bytes(&body)?;
    if txids.is_empty() || txids.len() > TRANSACTIONS_LIMIT {
        return Err(DomainError::BadRequest(format!(
            "txids must be between 1 and {TRANSACTIONS_LIMIT}"
        )));
    }
    let loaded: Vec<(Hash, Tx)> = stream::iter(txids)
        .map(|txid| {
            let forum = app.forum.clone();
            async move { Ok::<_, DomainError>((*txid.as_array(), forum.record(txid).await?.tx)) }
        })
        .buffer_unordered(TRANSACTIONS_CONCURRENCY)
        .try_collect()
        .await?;
    Ok(encoded(&to_bytes(&BTreeMap::from_iter(loaded))?))
}

fn client_ip(req: &HttpRequest) -> Option<IpAddr> {
    req.connection_info()
        .realip_remote_addr()
        .and_then(|value| value.parse().ok())
}

fn parse_public(text: &str) -> Result<[u8; 32], DomainError> {
    let text = text.strip_prefix("0x").unwrap_or(text);
    let bytes = hex::decode(text).map_err(|_| DomainError::BadRequest("key hex".to_string()))?;
    bytes
        .try_into()
        .map_err(|_| DomainError::BadRequest("key length".to_string()))
}

fn hex_of(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn encoded(bytes: &[u8]) -> HttpResponse {
    HttpResponse::Ok()
        .insert_header((header::CONTENT_TYPE, CONTENT_TYPE))
        .body(bytes.to_vec())
}

pub fn admin_routes(config: &mut web::ServiceConfig) {
    config
        .app_data(web::PayloadConfig::new(BODY_LIMIT))
        .app_data(MultipartFormConfig::default().total_limit(BODY_LIMIT))
        .route("/api/submit", web::post().to(submit_admin))
        .route("/api/query", web::post().to(query_admin))
        .route("/moderators", web::get().to(admin_moderators))
        .route("/moderators", web::post().to(admin_add_moderator))
        .route("/boards", web::post().to(admin_create_board))
        .route(
            "/backfill-board-counters",
            web::post().to(admin_backfill_board_counters),
        )
        .route(
            "/moderators/{esid}",
            web::delete().to(admin_remove_moderator),
        );
}

#[derive(Deserialize)]
struct BoardBody {
    slug: String,
}

#[derive(Deserialize)]
struct BackfillEntry {
    esid: String,
    board_counters: Vec<(String, BoardCounters)>,
}

async fn admin_backfill_board_counters(
    app: web::Data<App>,
    body: web::Json<Vec<BackfillEntry>>,
) -> Result<web::Json<serde_json::Value>, DomainError> {
    let entries = body
        .into_inner()
        .into_iter()
        .map(|entry| Ok((entry.esid.parse::<Esid>()?, entry.board_counters)))
        .collect::<Result<Vec<_>, ech_db_protocol::error::ProtocolError>>()?;
    let applied = entries.len();
    app.forum.backfill_board_counters(entries).await?;
    Ok(web::Json(
        serde_json::json!({ "ok": true, "applied": applied }),
    ))
}

async fn admin_create_board(
    app: web::Data<App>,
    body: web::Json<BoardBody>,
) -> Result<web::Json<serde_json::Value>, DomainError> {
    let id = app.forum.forum_id().await?;
    app.forum
        .execute(
            "forum.create_board",
            to_bytes(&(id, body.slug.clone(), Option::<Hash>::None))?,
        )
        .await?;
    Ok(web::Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize)]
struct ModeratorBody {
    esid: String,
}

async fn admin_moderators(
    app: web::Data<App>,
) -> Result<web::Json<serde_json::Value>, DomainError> {
    Ok(web::Json(moderators_json(&app.forum.moderators().await?)))
}

async fn admin_add_moderator(
    app: web::Data<App>,
    body: web::Json<ModeratorBody>,
) -> Result<web::Json<serde_json::Value>, DomainError> {
    let esid = parse_esid(&body.esid)?;
    Ok(web::Json(moderators_json(
        &app.forum.add_moderator(esid).await?,
    )))
}

async fn admin_remove_moderator(
    app: web::Data<App>,
    esid: web::Path<String>,
) -> Result<web::Json<serde_json::Value>, DomainError> {
    let esid = parse_esid(&esid)?;
    Ok(web::Json(moderators_json(
        &app.forum.remove_moderator(esid).await?,
    )))
}

fn moderators_json(members: &[Esid]) -> serde_json::Value {
    serde_json::json!({
        "moderators": members
            .iter()
            .map(|esid| hex_of(&to_bytes(esid).expect("esid encodes")))
            .collect::<Vec<_>>(),
    })
}

fn parse_esid(text: &str) -> Result<Esid, DomainError> {
    let bytes = hex::decode(text.strip_prefix("0x").unwrap_or(text))
        .map_err(|_| DomainError::BadRequest("esid hex".to_string()))?;
    from_bytes(&bytes).map_err(|_| DomainError::BadRequest("esid encoding".to_string()))
}
