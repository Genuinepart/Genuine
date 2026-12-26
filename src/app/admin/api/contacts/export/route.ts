import type { NextRequest } from "next/server";
import { authorize } from "@/lib/admin/access";
import { csvCell, csvResponse } from "@/lib/admin/csv";
import { exportContacts, parseContactFilters } from "@/lib/admin/lead-data";
import { LEAD_STATUS_LABELS, type LeadStatusValue } from "@/lib/admin/leads";

/** CSV of the current /admin/contacts filter (staff only, never cached). */
export async function GET(request: NextRequest) {
  const auth = await authorize("leads");
  if (!auth.ok) return new Response("Forbidden", { status: 403 });
  const { rows, error } = await exportContacts(auth.session.db, parseContactFilters(Object.fromEntries(request.nextUrl.searchParams)));
  if (error) return new Response(`Export failed: ${error.message}`, { status: 500 });
  const lines = rows.map((r) =>
    [r.createdAt, r.name, r.email, r.phone, r.summary, r.message, LEAD_STATUS_LABELS[r.status as LeadStatusValue] ?? r.status].map(csvCell).join(","),
  );
  return csvResponse(`contacts-${new Date().toISOString().slice(0, 10)}.csv`, ["received,name,email,phone,topic,message,status", ...lines]);
}
