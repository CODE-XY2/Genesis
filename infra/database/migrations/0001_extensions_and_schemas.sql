-- Migration 0001: Extensions and the 6 approved Genesis logical schemas
-- Note: pgvector dimension (1024) verified live against Ollama qwen3-embedding:0.6b before migration.
-- Strictly 6 schemas: auth, collaboration, knowledge, orchestration, research, audit (no 7th 'app' schema).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS collaboration;
CREATE SCHEMA IF NOT EXISTS knowledge;
CREATE SCHEMA IF NOT EXISTS orchestration;
CREATE SCHEMA IF NOT EXISTS research;
CREATE SCHEMA IF NOT EXISTS audit;
