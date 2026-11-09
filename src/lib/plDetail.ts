// Pure maths for the itemised Profit & Loss. Every item is one journal line of an expense account,
// shown as debit minus credit in integer cents, so reversals and edits come out negative and the
// items of an account add up to its P&L total. Nothing here touches the network.
import { inRange, type DateRange } from "./reportSums";

export interface PlRawLine {
  id: string;
  account_id: string;
  /** cents */
  debit: number;
  /** cents */
  credit: number;
  /** YYYY-MM-DD */
  entry_date: string;
  entry_description: string | null;
  entry_reference: string | null;
  source_type: string | null;
  source_id: string | null;
  memo: string | null;
}

export interface PlBill {
  id: string;
  bill_number: string | null;
  description: string | null;
  vendor_id: string | null;
  project_id: string | null;
}

export interface PlItem {
  lineId: string;
  accountId: string;
  date: string;
  description: string;
  reference: string;
  vendor: string;
  jobNumber: string;
  /** cents; debit minus credit */
  amount: number;
}

export interface PlLookups {
  bills: Map<string, PlBill>;
  vendorNames: Map<string, string>;
  jobNumbers: Map<string, string>;
}

const clean = (s: string | null | undefined) => (s ?? "").trim();

export function buildPlItems(lines: PlRawLine[], lookups: PlLookups): PlItem[] {
  return lines.map((l) => {
    const bill = l.source_type === "bill" && l.source_id ? lookups.bills.get(l.source_id) : undefined;
    const description = clean(bill?.description) || clean(l.entry_description) || clean(l.memo);
    const reference = bill ? clean(bill.bill_number) || clean(l.entry_reference) : clean(l.entry_reference);
    const vendor = bill?.vendor_id ? (lookups.vendorNames.get(bill.vendor_id) ?? "") : "";
    const jobNumber = bill?.project_id ? (lookups.jobNumbers.get(bill.project_id) ?? "") : "";
    return {
      lineId: l.id,
      accountId: l.account_id,
      date: l.entry_date,
      description,
      reference,
      vendor,
      jobNumber,
      amount: l.debit - l.credit,
    };
  });
}

/** Items of each account inside the range (inclusive), oldest first, ties by line id. */
export function groupItemsByAccount(items: PlItem[], range: DateRange): Map<string, PlItem[]> {
  const out = new Map<string, PlItem[]>();
  for (const it of items) {
    if (!inRange(it.date, range)) continue;
    const list = out.get(it.accountId);
    if (list) list.push(it);
    else out.set(it.accountId, [it]);
  }
  for (const list of out.values()) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.lineId < b.lineId ? -1 : 1));
  }
  return out;
}

export const sumItems = (items: PlItem[] | undefined) =>
  (items ?? []).reduce((s, i) => s + i.amount, 0);

/** The P&L account total (in currency units) against its listed items. diff is in cents. */
export function checkAccount(balanceUnits: number, items: PlItem[] | undefined) {
  const total = Math.round(balanceUnits * 100);
  const listed = sumItems(items);
  return { total, listed, diff: total - listed, ok: total === listed };
}
