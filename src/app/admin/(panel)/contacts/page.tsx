import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { FilterSelect, FilterTabs, SearchInput } from "@/components/admin/client";
import { EmptyRow, ErrorNotice, fmtDate, LEAD_STATUS_META, PageHeader, Pager, Table, TableSkeleton, Td, Th } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { telHref } from "@/lib/business/links";
import { requireArea } from "@/lib/admin/access";
import { pageNumber } from "@/lib/admin/db";
import { listLeads, parseContactFilters } from "@/lib/admin/lead-data";
import { LeadStatusSelect } from "../leads/lead-status-select";

export const metadata: Metadata = { title: "Contact Form" };
const PAGE_SIZE = 25;

async function ContactsView({ searchParams }: { searchParams: PageProps<"/admin/contacts">["searchParams"] }) {
  const { db } = await requireArea("leads", "/admin/contacts");
  const params = await searchParams;
  const filters = parseContactFilters(params);
  const page = pageNumber(params.page, 200);
  const list = await listLeads(db, filters, page, PAGE_SIZE);
  const active = { topic: filters.types.length === 1 ? filters.types[0] : undefined, status: filters.status, q: filters.q };
  const query = new URLSearchParams(Object.entries(active).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <>
      <FilterTabs
        param="topic"
        tabs={[
          { value: "", label: "Everyone" },
          { value: "contact", label: "Questions & orders" },
          { value: "part", label: "Part requests & fitment" },
        ]}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Name, email or phone…" />
        <FilterSelect param="status" label="Any status" options={Object.entries(LEAD_STATUS_META).map(([value, m]) => ({ value, label: m.label }))} />
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <a href={`/admin/api/contacts/export${query ? `?${query}` : ""}`}><Download aria-hidden /> Export CSV</a>
        </Button>
      </div>
      {list.error ? <div className="mb-3"><ErrorNotice message={list.error.message} /></div> : null}
      <Table minWidth={980}>
        <thead>
          <tr>
            <Th>Received</Th>
            <Th>Name</Th>
            <Th>Email</Th>
            <Th>Phone</Th>
            <Th>Message</Th>
            <Th className="w-40">Status</Th>
          </tr>
        </thead>
        <tbody>
          {list.rows.map((c) => {
            const href = `/admin/leads/${c.type}/${c.id}`;
            return (
              <tr key={`${c.type}-${c.id}`} className="hover:bg-muted/40">
                <Td className="whitespace-nowrap text-muted-foreground">{fmtDate(c.createdAt)}</Td>
                <Td><Link href={href} className="block max-w-48 truncate font-medium hover:text-primary">{c.name}</Link></Td>
                <Td><a href={`mailto:${c.email}`} className="block max-w-56 truncate hover:text-primary">{c.email}</a></Td>
                <Td className="whitespace-nowrap">{c.phone ? <a href={telHref(c.phone)} className="hover:text-primary">{c.phone}</a> : "—"}</Td>
                <Td>
                  <Link href={href} className="block max-w-96 hover:text-primary">
                    <span className="line-clamp-1 text-xs font-semibold">{c.summary}</span>
                    {c.message ? <span className="line-clamp-2 text-xs text-muted-foreground">{c.message}</span> : null}
                  </Link>
                </Td>
                <Td><LeadStatusSelect type={c.type} id={c.id} status={c.status} /></Td>
              </tr>
            );
          })}
          {list.rows.length === 0 ? (
            <EmptyRow colSpan={6}>{query ? "No contacts match these filters." : "Nobody has used the contact form yet. New messages appear here."}</EmptyRow>
          ) : null}
        </tbody>
      </Table>
      <Pager basePath="/admin/contacts" params={active} page={page} pageSize={PAGE_SIZE} total={list.total} />
    </>
  );
}

export default function AdminContactsPage(props: PageProps<"/admin/contacts">) {
  return (
    <>
      <PageHeader title="Contact Form" description="Everyone who sent a message from the Contact page, with their details. Open one to reply or add notes." />
      <Suspense fallback={<TableSkeleton />}>
        <ContactsView searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
