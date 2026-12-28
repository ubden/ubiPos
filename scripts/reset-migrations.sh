#!/usr/bin/env bash
# İlk sürüm yayımlanana kadar göçler tek dosyada tutulur: şema değişince ilk göç yeniden üretilir.
# Yayımdan sonra KULLANILMAZ; yerine `pnpm db:generate` ile yeni göç eklenir.
set -e
cd "$(dirname "$0")/../apps/server"
guards=$(cat migrations/0001_guards.sql)
rm -rf migrations
pnpm exec drizzle-kit generate --name init | tail -1
pnpm exec drizzle-kit generate --custom --name guards | tail -1
printf '%s\n' "$guards" > migrations/0001_guards.sql
