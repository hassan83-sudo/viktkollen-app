import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const service = readFileSync('src/services/cloudSyncService.js', 'utf8')
const migration = readFileSync('supabase/user_backups_security_hardening.sql', 'utf8')
const encryptionMigration = readFileSync(
  'supabase/migrations/20260915124145_encrypt_user_backups_with_vault_key.sql',
  'utf8',
)
const syncItemsMigration = readFileSync(
  'supabase/migrations/20260915125522_secure_user_sync_items.sql',
  'utf8',
)

describe('user_backups defense in depth', () => {
  it('adds the authenticated owner filter to backup reads and mutations', () => {
    expect(service.match(/\.eq\('user_id', auth\.user\.id\)/g).length).toBeGreaterThanOrEqual(5)
    expect(service).toContain("getLatestCloudBackup(auth.user.id)")
    expect(service).toContain(".eq('user_id', userId)")
  })

  it('keeps only the minimum authenticated table privileges', () => {
    expect(migration).toContain('revoke all privileges on table public.user_backups from anon;')
    expect(migration).toContain('revoke all privileges on table public.user_backups from authenticated;')
    expect(migration).toContain('grant select, insert, update, delete on table public.user_backups to authenticated;')
    expect(migration).toContain('revoke execute on function public.viktkollen_set_user_id() from public, anon, authenticated;')
    expect(migration).not.toMatch(/grant[^;]*\b(truncate|trigger|references)\b/i)
  })

  it('limits every backup policy to authenticated owners', () => {
    expect(migration.match(/create policy "InfoOnTheGo users [^"]+"/g)).toHaveLength(4)
    expect(migration.match(/on public\.user_backups[^;]+to authenticated/g)).toHaveLength(4)
    expect(migration.match(/\(select auth\.uid\(\)\) = user_id/g)).toHaveLength(5)
  })

  it('stores new backup payloads encrypted and migrates legacy rows after validation', () => {
    expect(service).toContain('encryptedPayload = await encryptBackupPayload(validation.payload)')
    expect(service).toContain('payload: encryptedPayload,')
    expect(service).toContain('name: null,')
    expect(service).not.toContain('payload: validation.payload,')
    expect(service).toContain('await migrateLegacyBackup(data, auth.user.id, validation.payload)')
    expect(service).toContain('payload.payload = await encryptBackupPayload(renamedBackup)')
    expect(encryptionMigration).toContain('create table if not exists private.user_backup_keys')
    expect(encryptionMigration).toContain('requester_id uuid := auth.uid()')
    expect(encryptionMigration).toContain('revoke all on function public.viktkollen_get_or_create_backup_key() from public, anon;')
    expect(encryptionMigration).toContain('grant execute on function public.viktkollen_get_or_create_backup_key() to authenticated;')
  })
})

describe('user_sync_items defense in depth', () => {
  it('removes anonymous access and keeps only authenticated CRUD', () => {
    expect(syncItemsMigration).toContain('revoke all privileges on table public.user_sync_items from anon, authenticated;')
    expect(syncItemsMigration).toContain('grant select, insert, update, delete on table public.user_sync_items to authenticated;')
    expect(syncItemsMigration).not.toMatch(/grant[^;]*\b(truncate|trigger|references)\b/i)
  })

  it('requires authenticated ownership and encrypted payloads', () => {
    expect(syncItemsMigration.match(/create policy "InfoOnTheGo users [^"]+"/g)).toHaveLength(4)
    expect(syncItemsMigration.match(/\(select auth\.uid\(\)\) = user_id/g)).toHaveLength(5)
    expect(syncItemsMigration).toContain("'viktkollen-sync-aes-cbc-hmac-v1'")
    expect(syncItemsMigration).toContain('add constraint user_sync_items_payload_encrypted check')
  })
})
