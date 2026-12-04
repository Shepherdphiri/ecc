# Ecom Command Centre

Multi-channel e-commerce operations dashboard designed for South African suppliers of housewares and appliances (`ZAR`, `Africa/Johannesburg`, configurable VAT).

## Architecture Principle

Nothing is hard-coded to a brand, category, sales channel, or warehouse. All brands (including alias resolution and auto-suggested brands), hierarchical categories, sales channels, stock locations, custom product attributes, fiscal calendar, VAT rate, and cover thresholds are user-managed data.

## Local & Supabase Setup

1. Copy `.env.example` to `.env` and fill in your Supabase URL, Anon Key, and PostgreSQL connection strings (`DATABASE_URL`, `DIRECT_URL`).
2. For local Postgres development:
   ```bash
   docker compose up -d
   npx prisma db push
   ```
   Or execute `supabase/migrations/0001_initial_schema.sql` inside your Supabase SQL Editor.
3. Install dependencies and start the server:
   ```bash
   npm install
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Express + Vite dev server on port 3000
- `npm run build` — Build production client bundle
- `npm run lint` — TypeScript typecheck (`tsc --noEmit`)
- `npm test` — Run Vitest business rules & importer test suite

## Milestone Status

- **Milestone 1 (Implemented)**: Project scaffold, Prisma + Supabase SQL schema, pure business rules + Vitest suite, Configuration screens (Brands, Categories, Channels, Locations, Custom Attributes, Operational Settings), generic XLSX/CSV Importer Engine with Marketplace Sales template, and Executive Overview dashboard with Inc/Ex VAT toggle and global filters.
- **Milestone 2 (Planned)**: Replenishment Planner, Inventory & Stock Cover heatmap, Channel & Product Performance virtualised grids, Pricing & Promotions builder, Returns & Quality watchlist, Listings Health, and Budget & Forecast trackers.
