use std::time::Duration;

use ech_board_server::{error::DomainError, generation};
use reqwest::{Client, RequestBuilder};

use crate::config::GatewayConfig;

#[derive(Clone)]
pub struct Gateway {
    http: Client,
    base_url: String,
}

impl Gateway {
    pub fn new(config: &GatewayConfig) -> Result<Self, DomainError> {
        let url = generation::http_url(&config.base_url)?;
        if url.query().is_some()
            || url.fragment().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(DomainError::Internal("invalid AI gateway URL".into()));
        }
        Ok(Self {
            http: generation::client(Duration::from_secs(180))?,
            base_url: url.as_str().trim_end_matches('/').to_owned(),
        })
    }

    pub fn post(&self, path: &str) -> RequestBuilder {
        self.http.post(format!("{}/{path}", self.base_url))
    }
}
