import {createClient} from '@libsql/client/web';

export function sqliteAdapter(client) {
  const adapt = (r) => ({
    results: Array.from(r.rows, row => Object.fromEntries(Object.entries(row))),
    meta: {changes: r.rowsAffected}
  });
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...values) => statement(sql, values),
    all: async () => adapt(await client.execute({sql, args})),
    first: async () => adapt(await client.execute({sql, args})).results[0] ?? null,
    run: async () => adapt(await client.execute({sql, args}))
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (list) => (await client.batch(
      list.map(({sql, args}) => ({sql, args})), 'write'
    )).map(adapt)
  };
}

export function hostedDatabase(values = process.env) {
  const url = values.TURSO_DATABASE_URL;
  const authToken = values.TURSO_AUTH_TOKEN;
  if (!url || !authToken) return null;
  const address = new URL(url);
  if (!['libsql:', 'https:'].includes(address.protocol)) throw Error('Use an HTTPS or libSQL Turso URL.');
  return sqliteAdapter(createClient({url, authToken}));
}
