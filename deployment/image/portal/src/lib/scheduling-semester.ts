/**
 * The semester picked on the Dashboard, remembered in a cookie so Term data, Timetable, Issues and the Course Scheduler open on it too.
 * A ?term= or ?run= in the address still wins.
 */
import { cookies } from "next/headers";

export const SEMESTER_COOKIE = "scheduling_term";

export async function chosenSemester(): Promise<string | undefined> {
  const v = (await cookies()).get(SEMESTER_COOKIE)?.value;
  return v && /^\d{4}[A-Z]{2}$/.test(v) ? v : undefined;
}
