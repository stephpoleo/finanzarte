// Imita la API de Supabase (registro, tablas y funciones) sobre un Postgres local.
// Cada consulta corre con el rol y la sesión del usuario, así que las reglas RLS son las reales.
// Solo para pruebas: nunca se publica ni se conecta a la base verdadera.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
const { types } = pg;

export function iniciar(pool, W, puerto, cabeceras = {}) {
  types.setTypeParser(1700, parseFloat);
  types.setTypeParser(20, Number);
  types.setTypeParser(1082, (x) => x);

  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'),
    q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const S = 'lab-local-secret';
  const sign = (c) => {
    const h = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(c);
    return h + '.' + crypto.createHmac('sha256', S).update(h).digest('base64url');
  };
  const claims = (r) => {
    try {
      const t = (r.headers.authorization || '').slice(7),
        [a, b, c] = t.split('.');
      if (
        crypto
          .createHmac('sha256', S)
          .update(a + '.' + b)
          .digest('base64url') !== c
      )
        return null;
      return JSON.parse(Buffer.from(b, 'base64url'));
    } catch {
      return null;
    }
  };
  const user = (u) => ({
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    user_metadata: u.raw_user_meta_data,
    app_metadata: { provider: 'email' },
    identities: [{ id: u.id }],
    created_at: u.created_at,
    confirmed_at: u.created_at,
    email_confirmed_at: u.created_at,
  });
  const sess = (u) => {
    const e = Math.floor(Date.now() / 1000) + 36000;
    return {
      access_token: sign({
        sub: u.id,
        email: u.email,
        role: 'authenticated',
        aud: 'authenticated',
        exp: e,
        user_metadata: u.raw_user_meta_data,
      }),
      token_type: 'bearer',
      expires_in: 36000,
      expires_at: e,
      refresh_token: 'r-' + u.id,
      user: user(u),
    };
  };
  const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
  function where(sp, v) {
    const w = [];
    for (const [k, val] of sp) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
      const i = val.indexOf('.'),
        o = val.slice(0, i),
        x = val.slice(i + 1);
      if (ops[o]) {
        v.push(x);
        w.push(`${q(k)} ${ops[o]} $${v.length}`);
      } else if (o === 'is') w.push(`${q(k)} is ${x === 'null' ? 'null' : x}`);
      else if (o === 'in') {
        const l = x
          .slice(1, -1)
          .split(',')
          .map((s) => s.replace(/^"|"$/g, ''))
          .filter(Boolean);
        v.push(l);
        w.push(`${q(k)}::text = any($${v.length}::text[])`);
      } else throw Error('filtro no soportado ' + k + '=' + val);
    }
    return w.length ? ' where ' + w.join(' and ') : '';
  }
  return new Promise((ok) => {
    const srv = http
      .createServer(async (r, s) => {
        const u = new URL(r.url, 'http://x');
        let body = '';
        for await (const c of r) body += c;
        const send = (c, o) => {
          s.writeHead(c, { 'content-type': 'application/json' });
          s.end(o === undefined ? '' : JSON.stringify(o));
        };
        try {
          const J = body ? JSON.parse(body) : {};
          if (u.pathname.startsWith('/sb/auth/v1/')) {
            const a = u.pathname.slice(12);
            if (a === 'signup') {
              const h = crypto.createHash('sha256').update(J.password).digest('hex');
              const d = await pool.query(
                'insert into auth.users(email,encrypted_password,raw_user_meta_data) values(lower($1),$2,$3) returning *',
                [J.email, h, J.data || {}],
              );
              return send(200, sess(d.rows[0]));
            }
            if (a === 'token') {
              const g = u.searchParams.get('grant_type');
              const d =
                g === 'password'
                  ? await pool.query('select * from auth.users where email=lower($1) and encrypted_password=$2', [
                      J.email,
                      crypto.createHash('sha256').update(J.password).digest('hex'),
                    ])
                  : await pool.query('select * from auth.users where id=$1', [J.refresh_token.slice(2)]);
              return d.rows[0]
                ? send(200, sess(d.rows[0]))
                : send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
            }
            if (a === 'user') {
              const c = claims(r);
              if (r.method === 'PUT' && J.data)
                await pool.query('update auth.users set raw_user_meta_data = raw_user_meta_data || $2 where id=$1', [c && c.sub, J.data]);
              const d = await pool.query('select * from auth.users where id=$1', [c && c.sub]);
              if (!d.rows[0]) return send(403, { error_code: 'user_not_found', msg: 'User not found' });
              return send(200, user(d.rows[0]));
            }
            return send(204);
          }
          if (u.pathname.startsWith('/sb/rest/v1/')) {
            const c = claims(r),
              t = u.pathname.slice(12),
              cl = await pool.connect();
            let out;
            try {
              await cl.query('begin');
              await cl.query(`set local role ${c ? 'authenticated' : 'anon'}`);
              await cl.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(c || { role: 'anon' })]);
              if (t.startsWith('rpc/')) {
                const f = t.slice(4),
                  k = Object.keys(J);
                const d = await cl.query(
                  `select * from public.${q(f)}(${k.map((x, i) => q(x) + ' := $' + (i + 1)).join(',')})`,
                  k.map((x) => J[x]),
                );
                const scalar = d.fields.length === 1 && d.fields[0].name === f;
                out = scalar ? (d.rows[0] ? d.rows[0][f] : null) : d.rows;
              } else {
                const v = [],
                  P = r.headers.prefer || '',
                  ret = P.includes('return=representation') ? ' returning *' : '';
                let sql;
                if (r.method === 'GET') {
                  const sl = u.searchParams.get('select') || '*';
                  const em = [...sl.matchAll(/(\w+)\(\*\)/g)]
                    .map((m) => {
                      const fk = { households: 'household_id', expenses: 'expense_id' }[m[1]];
                      return `,(select to_jsonb(z) from public.${q(m[1])} z where z.id=${q(t)}.${q(fk)}) as ${q(m[1])}`;
                    })
                    .join('');
                  sql = `select *${em} from public.${q(t)}` + where(u.searchParams, v);
                  const o = u.searchParams.get('order');
                  if (o)
                    sql +=
                      ' order by ' +
                      o
                        .split(',')
                        .map((x) => {
                          const [a, ...b] = x.split('.');
                          return q(a) + (b.includes('desc') ? ' desc' : ' asc');
                        })
                        .join(',');
                  if (u.searchParams.get('limit')) sql += ' limit ' + +u.searchParams.get('limit');
                } else if (r.method === 'POST') {
                  const L = Array.isArray(J) ? J : [J],
                    k = [...new Set(L.flatMap(Object.keys))];
                  sql = `insert into public.${q(t)}(${k.map(q)}) values ${L.map(
                    (x) =>
                      '(' +
                      k.map((y) => {
                        if (x[y] === undefined) return 'default';
                        v.push(x[y]);
                        return '$' + v.length;
                      }) +
                      ')',
                  )}`;
                  if (P.includes('merge-duplicates')) {
                    const oc = (u.searchParams.get('on_conflict') || 'id').split(',');
                    sql += ` on conflict(${oc.map(q)}) do update set ${k.map((x) => q(x) + '=excluded.' + q(x))}`;
                  }
                  sql += ret;
                } else if (r.method === 'PATCH') {
                  const k = Object.keys(J);
                  sql =
                    `update public.${q(t)} set ${k.map((x) => {
                      v.push(J[x]);
                      return q(x) + '=$' + v.length;
                    })}` +
                    where(u.searchParams, v) +
                    ret;
                } else if (r.method === 'DELETE') sql = `delete from public.${q(t)}` + where(u.searchParams, v) + ret;
                const d = await cl.query(sql, v);
                out = d.rows;
                if ((r.headers.accept || '').includes('pgrst.object')) {
                  if (out.length !== 1) {
                    await cl.query('rollback');
                    return send(406, {
                      code: 'PGRST116',
                      message: 'JSON object requested, multiple (or no) rows returned',
                      details: `The result contains ${out.length} rows`,
                    });
                  }
                  out = out[0];
                } else if (r.method !== 'GET' && !ret) out = undefined;
              }
              await cl.query('commit');
              return send(out === undefined ? 204 : 200, out);
            } catch (e) {
              await cl.query('rollback').catch(() => {});
              return send(e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400, { code: e.code, message: e.message });
            } finally {
              cl.release();
            }
          }
          let f = path.join(W, u.pathname);
          if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(W, 'index.html');
          const m = {
            '.js': 'text/javascript',
            '.mjs': 'text/javascript',
            '.css': 'text/css',
            '.html': 'text/html',
            '.svg': 'image/svg+xml',
            '.json': 'application/json',
          };
          s.writeHead(200, { ...cabeceras, 'content-type': m[path.extname(f)] || 'application/octet-stream' });
          fs.createReadStream(f).pipe(s);
        } catch (e) {
          send(500, { message: e.message, msg: e.message });
        }
      })
      .listen(puerto, '127.0.0.1', () => ok(srv));
  });
}
