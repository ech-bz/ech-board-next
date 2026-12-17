use std::cell::RefCell;

use serde::{Deserialize, Serialize};

use ech_board_entity::{EntityError, Upgrade};
use ech_board_entity_macros::versioned;
#[cfg(target_arch = "wasm32")]
use ech_db_guest::Host;
use ech_db_guest::{Author, Call, Esid, Request};

use crate::error::{ForumError, Result};
use crate::types::Hash;

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct Tripcode {
    pub secured: bool,
    pub value: String,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ServerContextLegacy {
    pub time: u64,
    pub country: Option<u32>,
    pub trip: Option<Tripcode>,
}

#[versioned(magic = b"echctx\xff\xff", legacy = ServerContextLegacy)]
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub enum ServerContext {
    V1(ServerContextV1),
    V2(ServerContextV2),
    V3(ServerContextV3),
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ServerContextV1 {
    pub time: u64,
    pub country: Option<u32>,
    pub trip: Option<Tripcode>,
    pub art: Option<Hash>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ServerContextV2 {
    pub time: u64,
    pub country: Option<u32>,
    pub trip: Option<Tripcode>,
    pub art: Option<Hash>,
    pub ai: Option<Hash>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ServerContextV3 {
    pub time: u64,
    pub country: Option<u32>,
    pub trip: Option<Tripcode>,
    pub generation: Option<Hash>,
}

impl From<ServerContextLegacy> for ServerContextV1 {
    fn from(value: ServerContextLegacy) -> Self {
        Self {
            time: value.time,
            country: value.country,
            trip: value.trip,
            art: None,
        }
    }
}

impl Upgrade<ServerContextV2> for ServerContextV1 {
    fn upgrade(&self) -> std::result::Result<ServerContextV2, EntityError> {
        Ok(ServerContextV2 {
            time: self.time,
            country: self.country,
            trip: self.trip.clone(),
            art: self.art,
            ai: None,
        })
    }
}

impl Upgrade<ServerContextV3> for ServerContextV2 {
    fn upgrade(&self) -> std::result::Result<ServerContextV3, EntityError> {
        Ok(ServerContextV3 {
            time: self.time,
            country: self.country,
            trip: self.trip.clone(),
            generation: self.art.or(self.ai),
        })
    }
}

impl ServerContext {
    pub fn decode_for_request(
        bytes: &[u8],
        requests: &UserRequestsV3,
    ) -> std::result::Result<Self, EntityError> {
        let context = Self::decode(bytes)?;
        if (
            context.country.is_some(),
            context.trip.is_some(),
            context.generation.is_some(),
        ) != (requests.geo, requests.trip, requests.generation.is_some())
        {
            return Err(EntityError::InvalidArguments);
        }
        Ok(context)
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct UserRequestsLegacy {
    pub geo: bool,
    pub trip: bool,
    pub postcount: bool,
}

#[versioned(magic = b"echctx\xff\xff", legacy = UserRequestsLegacy)]
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum UserRequests {
    V1(UserRequestsV1),
    V2(UserRequestsV2),
    V3(UserRequestsV3),
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct UserRequestsV1 {
    pub geo: bool,
    pub trip: bool,
    pub postcount: bool,
    pub art: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct UserRequestsV2 {
    pub geo: bool,
    pub trip: bool,
    pub postcount: bool,
    pub art: bool,
    pub ai: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum GenerationRequest {
    Art,
    Ai,
    Agi,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct UserRequestsV3 {
    pub geo: bool,
    pub trip: bool,
    pub postcount: bool,
    pub generation: Option<GenerationRequest>,
}

impl From<UserRequestsLegacy> for UserRequestsV1 {
    fn from(value: UserRequestsLegacy) -> Self {
        Self {
            geo: value.geo,
            trip: value.trip,
            postcount: value.postcount,
            art: false,
        }
    }
}

impl Upgrade<UserRequestsV2> for UserRequestsV1 {
    fn upgrade(&self) -> std::result::Result<UserRequestsV2, EntityError> {
        Ok(UserRequestsV2 {
            geo: self.geo,
            trip: self.trip,
            postcount: self.postcount,
            art: self.art,
            ai: false,
        })
    }
}

impl Upgrade<UserRequestsV3> for UserRequestsV2 {
    fn upgrade(&self) -> std::result::Result<UserRequestsV3, EntityError> {
        let generation = match (self.art, self.ai) {
            (false, false) => None,
            (true, false) => Some(GenerationRequest::Art),
            (false, true) => Some(GenerationRequest::Ai),
            (true, true) => return Err(EntityError::InvalidArguments),
        };
        Ok(UserRequestsV3 {
            geo: self.geo,
            trip: self.trip,
            postcount: self.postcount,
            generation,
        })
    }
}

impl Default for UserRequests {
    fn default() -> Self {
        Self::from(UserRequestsV3::default())
    }
}

struct State {
    request: Request,
    context: Context,
}

thread_local! {
    static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
}

pub struct Context {
    author: Author,
    time: u64,
    requests: UserRequests,
    generation: Option<Hash>,
    txid: [u8; 32],
}

impl Context {
    fn new(request: &Request, txid: [u8; 32]) -> Result<Self> {
        let requests =
            UserRequests::decode(&request.tx.user.ctx).map_err(|_| ForumError::NotAuthorized)?;
        let server = ServerContext::decode_for_request(&request.tx.server.ctx, &requests)
            .map_err(|_| ForumError::NotAuthorized)?;
        Ok(Self {
            author: request.tx.user.author.clone(),
            time: server.time,
            requests,
            generation: server.generation,
            txid,
        })
    }

    pub fn begin(request: Request, txid: [u8; 32]) -> Result<()> {
        let context = Self::new(&request, txid)?;
        STATE.with(|slot| *slot.borrow_mut() = Some(State { request, context }));
        Ok(())
    }

    #[cfg(target_arch = "wasm32")]
    pub fn read_only() -> bool {
        Host::read_only()
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn read_only() -> bool {
        unimplemented!("program requires the wasm runtime")
    }

    pub fn call() -> Call {
        Self::state(|state| state.request.tx.user.call.clone())
    }

    pub fn time() -> u64 {
        Self::state(|state| state.context.time)
    }

    pub fn txid() -> [u8; 32] {
        Self::state(|state| state.context.txid)
    }

    pub fn requests() -> UserRequests {
        Self::state(|state| state.context.requests)
    }

    pub fn generation() -> Option<Hash> {
        Self::state(|state| state.context.generation)
    }

    pub fn esid() -> Result<Esid> {
        Self::state(|state| match state.context.author {
            Author::User { esid, .. } => Some(esid),
            Author::Server => None,
        })
        .ok_or(ForumError::NotAuthorized)
    }

    pub fn sid(esid: &Esid) -> Result<[u8; 32]> {
        Self::state(|state| {
            state
                .request
                .decryptions
                .get(esid)
                .map(|decryption| decryption.sid)
        })
        .ok_or(ForumError::NotAuthorized)
    }

    pub fn author_sid() -> Result<[u8; 32]> {
        let esid = Self::esid()?;
        Self::sid(&esid)
    }

    pub fn is_server() -> bool {
        Self::state(|state| matches!(state.context.author, Author::Server))
    }

    pub fn is_author(author: &Esid) -> bool {
        Self::state(|state| match state.context.author {
            Author::User { esid, .. } => esid == *author,
            Author::Server => false,
        })
    }

    pub fn is_author_any(authors: &[Esid]) -> bool {
        Self::state(|state| match &state.context.author {
            Author::User { esid, .. } => authors.contains(esid),
            Author::Server => false,
        })
    }

    fn state<T>(f: impl FnOnce(&State) -> T) -> T {
        STATE.with(|slot| {
            let slot = slot.borrow();
            let state = slot.as_ref().expect("context is initialized");
            f(state)
        })
    }
}
