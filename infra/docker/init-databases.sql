-- Stage 1 infrastructure initialization template for PostgreSQL 17 + pgvector.
-- Executed only when Docker Compose creates a fresh postgres data volume (Stage 2+).
-- Separates Genesis application database (`genesis_app`) from TrueForge runtime (`trueforge`).

SELECT 'CREATE DATABASE genesis_app'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'genesis_app')\gexec

SELECT 'CREATE DATABASE trueforge'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'trueforge')\gexec
