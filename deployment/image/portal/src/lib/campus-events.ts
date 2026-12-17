import { withTenant } from "./digi-db";

/**
 * Campus events (the events.search tool): the events and class times imported into Digi (scripts/import-supabase.mjs), read only.
 * Anyone who can use Digi can see what is on; dates and times are in the campus time zone.
 */
export type CampusEvent = { name: string; type: string; date: string; start: string; end: string; location: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 31;
const MAX_ITEMS = 50;

export class EventSearchError extends Error {}

/** Words people use for Newman's teams that never appear in a game's name ("Women's Basketball at Northwest Missouri"). */
const ATHLETICS_WORDS = /\b(jets?|athletics?|fixtures?|games?|matches|sports?|teams?)\b/i;
/** Words that say nothing about which event is meant. */
const FILLER = /\b(newman|university|campus|all|any|list|show|upcoming|this|next|week|weekend|today|tomorrow|events?|happening|home|away|or|and|the|of|for|on|in)\b/gi;
/** An athletics event: its category says so, or its name is a sport. */
export const SPORT_SQL = `(e.type ~* '(athlet|sport|game)' or e.name ~* '(basketball|soccer|volleyball|baseball|softball|football|wrestling|bowling|golf|tennis|track|cross country|lacrosse|swim|esports|rugby|hockey)')`;

/**
 * What a search for events means. "Newman Jets athletics fixtures this week" names no event: it asks for the games, so it becomes an athletics
 * search with no name words; otherwise the words left after the filler must all be in the name. Before this, the whole text had to be in the
 * name, so a question about the Jets found nothing and Digi said there were no games (QA RT-05).
 */
export function eventQuery(text: string): { athletics: boolean; words: string[] } {
  const athletics = ATHLETICS_WORDS.test(text);
  const rest = text.replace(new RegExp(ATHLETICS_WORDS.source, "gi"), " ").replace(FILLER, " ");
  const words = (rest.match(/[\p{L}\p{N}'&.-]+/gu) ?? []).map((w) => w.replace(/^[.'-]+|[.'-]+$/g, "")).filter((w) => w.length > 1).slice(0, 6);
  return { athletics, words };
}

export async function searchEvents(
  tenantId: string, q: { from?: string; to?: string; text?: string; includeClasses?: boolean },
): Promise<{ from: string; to: string; items: CampusEvent[]; more: boolean }> {
  if ((q.from && !DATE.test(q.from)) || (q.to && !DATE.test(q.to))) throw new EventSearchError("Give dates as YYYY-MM-DD.");
  return withTenant(tenantId, async (c) => {
    const cfg = (await c.query("select configuration from tenants where id = $1", [tenantId])).rows[0]?.configuration as { timezone?: string } | undefined;
    const tz = cfg?.timezone || "America/Chicago";
    const today = (await c.query(`select to_char(now() at time zone $1, 'YYYY-MM-DD') as d`, [tz])).rows[0].d as string;
    const from = q.from || today;
    // no end date: 7 days counting the first (it was from + 7, an 8-day window, QA RT-03)
    const to = q.to || (await c.query(`select to_char($1::date + 6, 'YYYY-MM-DD') as d`, [from])).rows[0].d as string;
    const span = (await c.query(`select $2::date - $1::date as n`, [from, to])).rows[0].n as number;
    if (span < 0) throw new EventSearchError("The end date is before the start date.");
    if (span > MAX_DAYS) throw new EventSearchError(`Ask for at most ${MAX_DAYS} days at a time.`);

    const wanted = eventQuery(q.text ?? "");
    const { rows } = await c.query(
      `select e.name, e.type,
              to_char(o.starts_at at time zone $1, 'YYYY-MM-DD') as day, to_char(o.starts_at at time zone $1, 'HH24:MI') as st,
              to_char(o.ends_at at time zone $1, 'HH24:MI') as et,
              coalesce(nullif(concat_ws(', ', r.display_name, bl.name), ''), o.location_text, '') as location
         from event_occurrences o
         join events e on e.id = o.event_id
         left join rooms r on r.id = o.room_id
         left join buildings bl on bl.id = r.building_id
        where o.status = 'confirmed'
          and o.ends_at > now()
          and o.starts_at >= ($2::date)::timestamp at time zone $1
          and o.starts_at < ($3::date + 1)::timestamp at time zone $1
          and ($4 or e.type <> 'course')
          and (not $5 or ${SPORT_SQL})
          and e.name ilike all (select '%' || w || '%' from unnest($6::text[]) as w)
        order by o.starts_at, e.name
        limit ${MAX_ITEMS + 1}`,
      [tz, from, to, !!q.includeClasses, wanted.athletics, wanted.words],
    );
    const items = rows.slice(0, MAX_ITEMS).map((r): CampusEvent => ({ name: r.name, type: r.type, date: r.day, start: r.st, end: r.et, location: r.location }));
    return { from, to, items, more: rows.length > MAX_ITEMS };
  });
}
