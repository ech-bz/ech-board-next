use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::broadcast;

use bcs::to_bytes;
use ech_board_entity::{Changed, Entity, Output, Stored};
use ech_board_program::entity::{Board, BoardKey, Post, Thread, ThreadKey};
use ech_board_program::types::Hash;
use ech_db_protocol::id::Txid;
use ech_db_protocol::value::{Author, Tx, UserPart};

use crate::content::Store;
use crate::error::DomainError;
use crate::forum::Forum as ForumApi;
use crate::generation::Generator;
use crate::geo::Geo;
use crate::resources::{BlobPayload, Resources, ResourcesPayload};
use crate::submit_gate::SubmitGate;
use crate::tripcode::Trips;

const RESOURCES_ATTEMPTS: usize = 3;

pub struct App {
    pub forum: Arc<ForumApi>,
    pub hub: Arc<Hub>,
    pub content: Arc<Store>,
    pub geo: Arc<Geo>,
    pub trips: Arc<Trips>,
    pub generator: Option<Generator>,
    pub submit_gate: Option<SubmitGate>,
}

#[derive(Clone, Serialize)]
pub struct EntityPayload {
    pub kind: String,
    pub id: String,
    pub value: String,
}

#[derive(Clone, Serialize)]
pub struct ReactionEvent {
    pub author: String,
    pub post: String,
    pub value: Option<String>,
}

impl ReactionEvent {
    fn from_user(user: &UserPart) -> Result<Option<Self>, DomainError> {
        if user.call.function != "post.react" {
            return Ok(None);
        }
        let Author::User { esid, .. } = &user.author else {
            return Ok(None);
        };
        let (post, previous, reaction): (Hash, Option<Hash>, Hash) =
            bcs::from_bytes(&user.call.args)?;
        Ok(Some(Self {
            author: hex::encode(to_bytes(esid)?),
            post: hex::encode(post),
            value: (previous != Some(reaction)).then(|| hex::encode(reaction)),
        }))
    }
}

fn target_scope(function: &str, args: &[u8]) -> Option<(String, String)> {
    let scope: Hash = match function {
        "thread.ban" | "thread.unban" => {
            bcs::from_bytes::<(Hash, Hash, Option<Hash>, Option<u64>)>(args)
                .map(|value| value.0)
                .or_else(|_| bcs::from_bytes::<(Hash, Hash)>(args).map(|value| value.0))
                .ok()?
        }
        "board.ban" | "board.unban" => {
            bcs::from_bytes::<(Hash, Hash, Option<Hash>, Option<u64>)>(args)
                .map(|value| value.0)
                .or_else(|_| bcs::from_bytes::<(Hash, Hash)>(args).map(|value| value.0))
                .ok()?
        }
        _ => return None,
    };
    Some(match function {
        "thread.ban" | "thread.unban" => (String::new(), hex_of(&scope)),
        _ => (hex_of(&scope), String::new()),
    })
}

#[derive(Clone, Serialize)]
pub struct EventPayload {
    pub entities: Vec<EntityPayload>,
    pub contents: Vec<BlobPayload>,
    pub attachments: Vec<BlobPayload>,
    pub transactions: Vec<BlobPayload>,
}

#[derive(Clone, Serialize)]
pub struct Event {
    pub txid: String,
    pub function: String,
    pub reaction: Option<ReactionEvent>,
    pub board: String,
    pub thread: String,
    pub payload: EventPayload,
}

pub struct Hub {
    sender: broadcast::Sender<Event>,
}

impl Default for Hub {
    fn default() -> Self {
        Self::new()
    }
}

impl Hub {
    pub fn new() -> Self {
        let (sender, _) = broadcast::channel(1024);
        Self { sender }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Event> {
        self.sender.subscribe()
    }

    pub fn publish(&self, event: Event) {
        let _ = self.sender.send(event);
    }

    fn scope(&self, entities: &[EntityPayload]) -> Result<(String, String), DomainError> {
        if let Some(post) = changed_entity::<Post>(entities)? {
            let board = Board::id(&BoardKey {
                slug: post.value.key.board.clone(),
            });
            let thread = Thread::id(&ThreadKey {
                number: post.value.thread,
                board: post.value.key.board,
            });
            return Ok((hex_of(&board), hex_of(&thread)));
        }
        if let Some(thread) = changed_entity::<Thread>(entities)? {
            let board = Board::id(&BoardKey {
                slug: thread.value.key.board.clone(),
            });
            return Ok((hex_of(&board), thread.id));
        }
        if let Some(board) = changed_entity::<Board>(entities)? {
            return Ok((board.id, String::new()));
        }
        Ok((String::new(), String::new()))
    }

    pub fn spawn(self: &Arc<Self>, forum: Arc<ForumApi>, content: Arc<Store>) {
        let hub = self.clone();
        tokio::spawn(async move {
            let mut cursor = match forum.last().await {
                Ok(Some(record)) => match record.tx.txid(&forum.root()) {
                    Ok(txid) => Some(txid),
                    Err(error) => {
                        tracing::warn!(%error, "journal cursor");
                        return;
                    }
                },
                Ok(None) => None,
                Err(error) => {
                    tracing::warn!(%error, "journal head");
                    return;
                }
            };
            loop {
                let history_started = Instant::now();
                match forum.history(cursor).await {
                    Ok(records) => {
                        let history_ms = history_started.elapsed().as_secs_f64() * 1000.0;
                        let received = Instant::now();
                        let mut pending = Vec::new();
                        let mut next = cursor;
                        let mut keys: Vec<(String, Hash)> = Vec::new();
                        let mut seen: BTreeSet<(String, Hash)> = BTreeSet::new();
                        for record in records {
                            let Ok(txid) = record.tx.txid(&forum.root()) else {
                                continue;
                            };
                            if Some(txid) == cursor {
                                continue;
                            }
                            next = Some(txid);
                            let reaction = match ReactionEvent::from_user(&record.tx.user) {
                                Ok(reaction) => reaction,
                                Err(error) => {
                                    tracing::warn!(%error, %txid, "journal reaction");
                                    continue;
                                }
                            };
                            let changes = decode_changes(&record.result);
                            for change in &changes {
                                let key = (change.namespace.clone(), change.id);
                                if seen.insert(key.clone()) {
                                    keys.push(key);
                                }
                            }
                            pending.push(Pending {
                                txid,
                                tx: record.tx.clone(),
                                function: record.tx.user.call.function.clone(),
                                reaction,
                                changes,
                            });
                        }
                        if pending.is_empty() {
                            tokio::time::sleep(Duration::from_millis(50)).await;
                            continue;
                        }
                        let collected = match forum.changes(keys.clone()).await {
                            Ok(collected) => collected,
                            Err(error) => {
                                tracing::warn!(%error, requests = keys.len(), "journal changes");
                                tokio::time::sleep(Duration::from_secs(1)).await;
                                continue;
                            }
                        };
                        let values: BTreeMap<(String, Hash), Vec<u8>> =
                            keys.into_iter().zip(collected.entities).collect();
                        let threads: BTreeMap<Hash, Vec<u8>> =
                            collected.threads.into_iter().collect();
                        let transactions: BTreeMap<Hash, Tx> = collected
                            .txids
                            .into_iter()
                            .zip(collected.transactions)
                            .collect();
                        let queue_ms = received.elapsed().as_secs_f64() * 1000.0;
                        let mut prepared = Vec::with_capacity(pending.len());
                        let mut total = Resources::default();
                        for entry in pending {
                            let mut payloads = Vec::with_capacity(entry.changes.len());
                            let mut raws = Vec::with_capacity(entry.changes.len());
                            let mut complete = true;
                            for change in &entry.changes {
                                let key = (change.namespace.clone(), change.id);
                                let Some(bytes) = values.get(&key) else {
                                    complete = false;
                                    break;
                                };
                                payloads.push(EntityPayload {
                                    kind: change.namespace.clone(),
                                    id: hex_of(&change.id),
                                    value: hex_of(bytes),
                                });
                                raws.push((change.namespace.clone(), change.id, bytes.clone()));
                            }
                            if !complete {
                                tracing::warn!(txid = %entry.txid, "journal values");
                                continue;
                            }
                            let (board, thread) = match hub.scope(&payloads) {
                                Ok((board, thread)) if !board.is_empty() || !thread.is_empty() => {
                                    (board, thread)
                                }
                                Ok(_) => target_scope(&entry.function, &entry.tx.user.call.args)
                                    .unwrap_or_default(),
                                Err(error) => {
                                    tracing::warn!(%error, txid = %entry.txid, "journal scope");
                                    continue;
                                }
                            };
                            let set = raws
                                .iter()
                                .try_fold(Resources::default(), |mut set, (namespace, _, bytes)| {
                                    set.extend(&Resources::decode(namespace, bytes)?);
                                    Ok(set)
                                })
                                .and_then(|set| set.resolve_values(&threads));
                            let set = match set {
                                Ok(set) => set,
                                Err(error) => {
                                    tracing::warn!(%error, txid = %entry.txid, "journal resources");
                                    continue;
                                }
                            };
                            total.extend(&set);
                            prepared.push((entry, payloads, board, thread, set));
                        }
                        let resources_started = Instant::now();
                        let mut attempt = 0;
                        let loaded = loop {
                            attempt += 1;
                            match total.load_ready(&content, &transactions, ()).await {
                                Ok(loaded) => break Some(loaded),
                                Err(error) => {
                                    tracing::warn!(%error, attempt, "journal resources");
                                    if attempt >= RESOURCES_ATTEMPTS {
                                        break None;
                                    }
                                    tokio::time::sleep(Duration::from_millis(200 * attempt as u64))
                                        .await;
                                }
                            }
                        };
                        let resources_ms = resources_started.elapsed().as_secs_f64() * 1000.0;
                        if history_ms + queue_ms + resources_ms >= 100.0 {
                            tracing::info!(
                                events = prepared.len(),
                                history_ms,
                                queue_ms,
                                resources_ms,
                                "slow live update"
                            );
                        }
                        if let Some(loaded) = loaded {
                            for (entry, payloads, board, thread, set) in prepared {
                                emit(&hub, entry, payloads, board, thread, set.payload(&loaded));
                            }
                        }
                        cursor = next;
                    }
                    Err(error) => {
                        tracing::warn!(%error, "journal polling");
                        tokio::time::sleep(Duration::from_secs(1)).await;
                    }
                }
            }
        });
    }
}

fn hex_of(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn emit(
    hub: &Hub,
    entry: Pending,
    entities: Vec<EntityPayload>,
    board: String,
    thread: String,
    sliced: Result<ResourcesPayload, DomainError>,
) {
    let resources = match sliced {
        Ok(resources) => resources,
        Err(error) => {
            tracing::warn!(%error, txid = %entry.txid, "journal slice");
            return;
        }
    };
    let mut transactions = resources.transactions;
    let txid = hex_of(entry.txid.as_bytes());
    if !transactions.iter().any(|item| item.hash == txid) {
        match to_bytes(&entry.tx) {
            Ok(bytes) => transactions.push(BlobPayload {
                hash: txid,
                value: hex_of(&bytes),
            }),
            Err(error) => tracing::warn!(%error, txid = %entry.txid, "journal tx encode"),
        }
    }
    hub.publish(Event {
        txid: entry.txid.to_string(),
        function: entry.function,
        reaction: entry.reaction,
        board,
        thread,
        payload: EventPayload {
            entities,
            contents: resources.contents,
            attachments: resources.attachments,
            transactions,
        },
    });
}

struct ChangedEntity<T: Stored> {
    id: String,
    value: Entity<T>,
}

fn changed_entity<T: Stored>(
    entities: &[EntityPayload],
) -> Result<Option<ChangedEntity<T>>, DomainError> {
    let Some(entity) = entities.iter().find(|entity| entity.kind == T::NAMESPACE) else {
        return Ok(None);
    };
    let bytes =
        hex::decode(&entity.value).map_err(|error| DomainError::Store(error.to_string()))?;
    let mut value: Entity<T> = bcs::from_bytes(&bytes)?;
    value
        .migrate()
        .map_err(|error| DomainError::Store(error.to_string()))?;
    Ok(Some(ChangedEntity {
        id: entity.id.clone(),
        value,
    }))
}

fn decode_changes(result: &[u8]) -> Vec<Changed> {
    bcs::from_bytes::<Output>(result)
        .map(|output| output.entities)
        .unwrap_or_default()
}

struct Pending {
    txid: Txid,
    tx: Tx,
    function: String,
    reaction: Option<ReactionEvent>,
    changes: Vec<Changed>,
}
