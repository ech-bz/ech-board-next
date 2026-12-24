use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use actix_web::body::MessageBody;
use actix_web::dev::{ServiceRequest, ServiceResponse};
use actix_web::error::{ErrorInternalServerError, ResponseError};
use actix_web::http::{header, StatusCode};
use actix_web::middleware::Next;
use actix_web::{web, HttpRequest, HttpResponse};

use crate::error::DomainError;
use crate::realtime::App;

const VERIFICATION: &str = "x-ech-gate-verification";
const DENIED: &str = "x-ech-gate-denied";

pub struct SubmitGate {
    bindings: Mutex<HashMap<String, Binding>>,
}

struct Binding {
    sid: [u8; 32],
    expires: u64,
}

pub(crate) struct Verification<'a> {
    id: &'a str,
    expires: u64,
}

impl SubmitGate {
    pub fn new() -> Self {
        Self {
            bindings: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn verification(req: &HttpRequest) -> Option<Verification<'_>> {
        let value = req.headers().get(VERIFICATION)?.to_str().ok()?;
        let mut fields = value.splitn(3, ':');
        let id = fields.next()?;
        let expires = fields.next()?.parse().ok()?;
        if expires <= now()
            || id.len() != 32
            || !id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return None;
        }
        Some(Verification { id, expires })
    }

    pub(crate) fn bind(
        &self,
        verification: Verification<'_>,
        sid: [u8; 32],
    ) -> Result<bool, DomainError> {
        let mut bindings = self
            .bindings
            .lock()
            .map_err(|_| DomainError::Internal("submit verification state unavailable".into()))?;
        let now = now();
        if verification.expires <= now {
            return Ok(false);
        }
        if let Some(binding) = bindings
            .get(verification.id)
            .filter(|binding| binding.expires > now)
        {
            return Ok(binding.sid == sid);
        }
        bindings.retain(|_, binding| binding.expires > now);
        bindings.insert(
            verification.id.to_owned(),
            Binding {
                sid,
                expires: verification.expires,
            },
        );
        Ok(true)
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
}

pub(crate) async fn admit(
    request: ServiceRequest,
    next: Next<impl MessageBody + 'static>,
) -> actix_web::Result<ServiceResponse<impl MessageBody>> {
    let app = request
        .app_data::<web::Data<App>>()
        .ok_or_else(|| ErrorInternalServerError("missing board app"))?;
    let denied = request.headers().contains_key(DENIED);
    let rejection = match app.submit_gate {
        Some(_) if denied || SubmitGate::verification(request.request()).is_none() => {
            Some(SubmitGate::required())
        }
        None if denied => Some(HttpResponse::Forbidden().finish()),
        _ => None,
    };
    if let Some(response) = rejection {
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
