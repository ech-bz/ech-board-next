use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};

use actix_web::body::MessageBody;
use actix_web::dev::{ServiceRequest, ServiceResponse};
use actix_web::error::{ErrorInternalServerError, ResponseError};
use actix_web::http::{StatusCode, header};
use actix_web::middleware::Next;
use actix_web::{HttpRequest, HttpResponse, web};
use ech_board_entity::Stored;
use ech_board_program::component::permissions::Permissions;
use ech_board_program::entity::{
    Board, BoardKey, Forum as ForumEntity, ForumKey, Post, Thread, ThreadKey,
};
use ech_board_program::types::{Esid, Hash, Sid};
use ech_db_protocol::value::{Author, Call};

use crate::content;
use crate::error::DomainError;
use crate::forum::Forum;
use crate::http::Signed;
use crate::postpart;
use crate::realtime::App;
use crate::resources::entity;

const VERIFICATION: &str = "x-ech-gate-verification";
const DENIED: &str = "x-ech-gate-denied";
const MIN_POSTS_WITHOUT_CAPTCHA: u64 = 25;

pub(crate) async fn allows(
    req: &HttpRequest,
    forum: &Forum,
    signed: &[Signed],
    sid: Sid,
) -> Result<bool, DomainError> {
    let verified = matches_verification(req, forum, signed)?;
    if verified && signed.len() == 1 {
        return Ok(true);
    }
    let counters = forum.board_counters(sid).await?;
    let forum_exempt = counters
        .values()
        .fold(0u64, |total, counter| total.saturating_add(counter.posts))
        >= MIN_POSTS_WITHOUT_CAPTCHA;
    let established_boards: HashSet<_> = counters
        .into_iter()
        .filter(|(_, counter)| counter.posts >= MIN_POSTS_WITHOUT_CAPTCHA)
        .map(|(slug, _)| Board::id(&BoardKey { slug }))
        .collect();
    let mut needs_verification = false;
    let mut has_post_requiring_verification = false;
    let mut forum_moderators = None;
    for entry in signed {
        let call = &entry.user.call;
        if forum_exempt
            && board_id(forum, call)
                .await?
                .is_none_or(|board| established_boards.contains(&board))
        {
            continue;
        }
        if moderation_allowed(forum, entry, &mut forum_moderators).await? {
            continue;
        }
        needs_verification = true;
        if postpart::creates_post(&call.function) {
            if has_post_requiring_verification {
                return Err(DomainError::BadRequest(
                    "submit posts requiring a fresh verification separately".into(),
                ));
            }
            has_post_requiring_verification = true;
        }
    }
    Ok(!needs_verification || verified)
}

async fn moderation_allowed(
    forum: &Forum,
    entry: &Signed,
    forum_moderators: &mut Option<Vec<Esid>>,
) -> Result<bool, DomainError> {
    let call = &entry.user.call;
    let required = match call.function.as_str() {
        "forum.set_title"
        | "forum.set_pow_bits"
        | "forum.ban"
        | "forum.unban"
        | "board.create"
        | "board.add_moderator"
        | "board.remove_moderator"
        | "board.set_readonly"
        | "board.set_bump_limit"
        | "board.set_max_media"
        | "board.set_post_rate_limit"
        | "board.set_reaction_rate_limit"
        | "board.set_pow_bits"
        | "board.set_ignore_forum_bans" => Permissions::ForumMod,
        "board.ban"
        | "board.unban"
        | "board.set_description"
        | "board.set_reactions"
        | "board.set_pinned"
        | "thread.set_pinned" => Permissions::BoardMod,
        "thread.set_admin" | "thread.add_moderator" | "thread.remove_moderator" => {
            Permissions::ThreadAdmin
        }
        "thread.ban"
        | "thread.unban"
        | "thread.set_closed"
        | "thread.set_deleted"
        | "thread.set_topic"
        | "thread.set_min_posts"
        | "thread.set_allow_art"
        | "thread.set_allow_ai"
        | "thread.set_allow_agi"
        | "post.set_text"
        | "post.set_deleted"
        | "post.ban_media"
        | "post.unban_media"
        | "post.set_mod_note" => Permissions::ThreadMod,
        _ => return Ok(false),
    };
    let Author::User { esid, .. } = &entry.user.author else {
        return Ok(false);
    };
    if forum_moderators.is_none() {
        *forum_moderators = Some(
            entity::<ForumEntity>(forum, ForumEntity::id(&ForumKey {}))
                .await?
                .moderators
                .clone(),
        );
    }
    if forum_moderators
        .as_ref()
        .is_some_and(|mods| mods.contains(esid))
    {
        return Ok(true);
    }
    if required == Permissions::ForumMod {
        return Ok(false);
    }

    let id = submit_target(call)?;
    let thread = match call.function.split_once('.') {
        Some(("thread", _)) => Some(entity::<Thread>(forum, id).await?),
        Some(("post", _)) => {
            let post = entity::<Post>(forum, id).await?;
            let thread = Thread::id(&ThreadKey {
                board: post.key.board.clone(),
                number: post.thread,
            });
            Some(entity::<Thread>(forum, thread).await?)
        }
        _ => None,
    };
    let board = match thread {
        Some(thread) => {
            if required <= Permissions::ThreadAdmin && thread.admin.as_ref() == Some(esid)
                || required == Permissions::ThreadMod && thread.moderators.contains(esid)
            {
                return Ok(true);
            }
            Board::id(&BoardKey {
                slug: thread.key.board.clone(),
            })
        }
        None => id,
    };
    Ok(entity::<Board>(forum, board)
        .await?
        .moderators
        .contains(esid))
}

async fn board_id(forum: &Forum, call: &Call) -> Result<Option<Hash>, DomainError> {
    let function = call.function.as_str();
    let namespace = match function {
        "board.create" | "post.my_votes" => return Ok(None),
        function if postpart::creates_post(function) => "board",
        function => function
            .split_once('.')
            .map_or("", |(namespace, _)| namespace),
    };
    if !matches!(namespace, "board" | "post" | "thread") {
        return Ok(None);
    }
    let id = submit_target(call)?;
    let slug = match namespace {
        "post" => entity::<Post>(forum, id).await?.key.board,
        "thread" => entity::<Thread>(forum, id).await?.key.board,
        _ => return Ok(Some(id)),
    };
    Ok(Some(Board::id(&BoardKey { slug })))
}

fn submit_target(call: &Call) -> Result<Hash, DomainError> {
    call.args
        .get(..32)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| DomainError::BadRequest("missing submit target".into()))
}

fn matches_verification(
    req: &HttpRequest,
    forum: &Forum,
    signed: &[Signed],
) -> Result<bool, DomainError> {
    let Some(binding) = verification_binding(req) else {
        return Ok(false);
    };
    let txids: Vec<Hash> = signed
        .iter()
        .map(|entry| forum.txid(&entry.user).map(|id| *id.as_array()))
        .collect::<Result<_, _>>()?;
    Ok(binding == hex::encode(content::hash(&bcs::to_bytes(&txids)?)))
}

fn verification_binding(req: &HttpRequest) -> Option<&str> {
    if req.headers().contains_key(DENIED) {
        return None;
    }
    let value = req.headers().get(VERIFICATION)?.to_str().ok()?;
    let (_, proof) = value.split_once(':')?;
    let (expires, binding) = proof.split_once(':')?;
    (expires.parse::<u64>().ok()? > now()).then_some(binding)
}

pub(crate) fn required() -> HttpResponse {
    let mut response = DomainError::Http {
        status: StatusCode::FORBIDDEN.as_u16(),
        message: "Verify access before submitting.".into(),
    }
    .error_response();
    let headers = response.headers_mut();
    headers.insert(
        header::HeaderName::from_static("x-ech-gate"),
        header::HeaderValue::from_static("required"),
    );
    headers.insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

pub(crate) async fn admit(
    request: ServiceRequest,
    next: Next<impl MessageBody + 'static>,
) -> actix_web::Result<ServiceResponse<impl MessageBody>> {
    let app = request
        .app_data::<web::Data<App>>()
        .ok_or_else(|| ErrorInternalServerError("missing board app"))?;
    if !app.submit_gate && request.headers().contains_key(DENIED) {
        let response = HttpResponse::Forbidden().finish();
        return Ok(request.into_response(response).map_into_right_body());
    }
    Ok(next.call(request).await?.map_into_left_body())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
