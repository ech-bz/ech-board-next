mod agi;
mod ai;
mod art;
mod config;
mod gateway;
mod post_context;
mod source;

use std::path::PathBuf;

use actix_web::{web, HttpRequest, HttpResponse, ResponseError};
use bytes::Bytes;
use clap::Parser;
use ech_board_program::context::GenerationRequest;
use ech_board_server::error::DomainError;
use ech_board_server::generation::{self, Failure, Generate, BCS, REQUEST_LIMIT};
use tracing_subscriber::EnvFilter;

use agi::Agi;
use ai::Ai;
use art::Art;
use config::Config;
use gateway::Gateway;
use post_context::PostContext;
use source::Source;

#[derive(Parser)]
struct Args {
    #[arg(long, default_value = "generation.json")]
    config: PathBuf,
}

struct App {
    token: String,
    source: Source,
    ai: Ai,
    art: Art,
    agi: Option<Agi>,
}

impl App {
    async fn generate(&self, input: Generate) -> Result<Bytes, DomainError> {
        if input.forum != self.source.forum() {
            return Err(DomainError::BadRequest(
                "generation forum does not match domain key".into(),
            ));
        }
        let context = PostContext::new(&self.source, input.program);
        let post = self.source.text(input.text_hash).await?;
        match input.kind {
            GenerationRequest::Art => {
                let context = context
                    .art(
                        &post,
                        input.media,
                        self.art.max_images(),
                        self.art.context_tokens(),
                    )
                    .await?;
                self.art.generate(&context.prompt, &context.images).await
            }
            GenerationRequest::Ai => {
                let context = context
                    .ai(
                        &post,
                        input.media,
                        self.ai.max_images(),
                        self.ai.max_context_tokens(),
                    )
                    .await?;
                self.ai.generate(&context.prompt, &context.images).await
            }
            GenerationRequest::Agi => {
                let agi = self.agi.as_ref().ok_or_else(|| DomainError::Http {
                    status: 503,
                    message: "RAG unavailable".into(),
                })?;
                let context = context.agi(&post, input.media, agi).await?;
                let answer = agi
                    .answer
                    .generate_with_context(
                        &context.references,
                        &context.request,
                        context.instructions,
                    )
                    .await?;
                Ok(agi::format_references(
                    answer,
                    input.forum,
                    &context.sources,
                    &context.image_sources,
                ))
            }
        }
    }
}

async fn generate(app: web::Data<App>, request: HttpRequest, body: web::Bytes) -> HttpResponse {
    let result = async {
        generation::authorize(&request, &app.token)?;
        let input: Generate = bcs::from_bytes(&body)?;
        let txid = input.txid;
        let result = app.generate(input).await;
        if let Err(error) = &result {
            tracing::warn!(%txid, %error, "generation failed");
        }
        result
    }
    .await;

    match result {
        Ok(bytes) => HttpResponse::Ok().content_type(BCS).body(bytes),
        Err(error) => {
            let status = error.status_code();
            let message = match error {
                DomainError::BadRequest(message) | DomainError::Http { message, .. } => message,
                _ => status
                    .canonical_reason()
                    .unwrap_or("Generation failed")
                    .into(),
            };
            HttpResponse::build(status).json(Failure { message })
        }
    }
}

#[actix_web::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env())
        .init();
    let args = Args::parse();
    let config: Config = serde_json::from_slice(&std::fs::read(&args.config)?)?;
    let gateway = Gateway::new(&config.gateway)?;
    let app = web::Data::new(App {
        token: generation::bearer(&config.token)?,
        source: Source::new(&args.config)?,
        ai: Ai::new(&config.ai, &gateway),
        art: Art::new(&config.art, &gateway)?,
        agi: config
            .agi
            .as_ref()
            .map(|config| Agi::new(config, &gateway))
            .transpose()?,
    });
    actix_web::HttpServer::new(move || {
        actix_web::App::new()
            .app_data(app.clone())
            .app_data(web::PayloadConfig::new(REQUEST_LIMIT))
            .route("/health", web::get().to(|| async { "ok" }))
            .route("/generate", web::post().to(generate))
    })
    .bind(config.listen)?
    .run()
    .await?;
    Ok(())
}
