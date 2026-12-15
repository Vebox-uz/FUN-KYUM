.PHONY: dev client server build test check fmt

dev:
	@echo 'Starting Rust API and Vite client. Requires Postgres and DATABASE_URL.'
	@trap 'kill 0' INT TERM; cargo run --manifest-path server/Cargo.toml & npm run dev

client:
	npm run dev

server:
	cargo run --manifest-path server/Cargo.toml

build:
	npm run build
	cargo build --manifest-path server/Cargo.toml --release

test:
	npm test
	cargo test --manifest-path server/Cargo.toml

check:
	npm run typecheck
	npm run test
	cargo fmt --manifest-path server/Cargo.toml -- --check
	cargo clippy --manifest-path server/Cargo.toml --all-targets -- -D warnings

fmt:
	cargo fmt --manifest-path server/Cargo.toml
