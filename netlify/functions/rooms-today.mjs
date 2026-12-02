// «Rom i dag» for the portal. Checks that the caller is a portal member,
// then asks the room calendar for today's rooms using a shared secret.
const SUPABASE_URL = 'https://tjzxtgslprmxmrvvegpu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_9J9D0Btg8I6bM-rBhtdQ0g_5AghkPVI';
const ROOM_CALENDAR = 'https://cranioklinikken-romkalender.netlify.app/api/calendar?view=portal-today';

const reply = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

export default async function handler(request) {
  if (request.method !== 'GET') return reply(405, { error: 'Metoden støttes ikke.' });
  const auth = request.headers.get('authorization') || '';
  if (!/^Bearer [\w.-]+$/.test(auth)) return reply(401, { error: 'Logg inn.' });

  // Row-level security only returns rows to active members, so an empty list means no access.
  const members = await fetch(`${SUPABASE_URL}/rest/v1/cranio_members?select=email&limit=1`, {
    headers: { apikey: SUPABASE_KEY, Authorization: auth },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!members?.ok || !(await members.json()).length) return reply(403, { error: 'Ingen tilgang.' });

  const token = process.env.PORTAL_FEED_TOKEN;
  if (!token) return reply(503, { error: 'Romoversikten er ikke satt opp.' });
  const res = await fetch(ROOM_CALENDAR, { headers: { 'x-portal-token': token }, redirect: 'error', signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res?.ok) return reply(503, { error: 'Romkalenderen svarer ikke akkurat nå.' });
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items.map(({ name, room, start, end }) => ({
    name: String(name ?? ''), room: room === 'maxilla' || room === 'mandibula' ? room : null,
    start: String(start ?? ''), end: String(end ?? ''),
  })) : [];
  return reply(200, { date: data.date, items });
}

export const config = { path: '/api/rom-i-dag' };
