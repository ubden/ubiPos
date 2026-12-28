import pg from 'pg';

/** Önceki denemeden kalan şemalar silinir; yalnız testlerin açtığı `t_…` adlılar. */
export default async function clean(): Promise<(() => Promise<void>) | undefined> {
  const url = process.env.UBIPOS_TEST_POSTGRES;
  if (!url) return undefined;
  const sweep = async () => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    const { rows } = await c.query<{ nspname: string }>("select nspname from pg_namespace where nspname ~ '^t_[0-9a-f]{16}$'");
    for (const r of rows) await c.query(`drop schema "${r.nspname}" cascade`);
    await c.end();
  };
  await sweep();
  return sweep;
}
