import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { presetRange } from "@/lib/generalLedger";

interface RangeProps {
  mode: "range";
  today: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}

interface AsAtProps {
  mode: "as-at";
  today: string;
  date: string;
  onChange: (date: string) => void;
}

/** Date controls shared by the reports. Plain YYYY-MM-DD strings, Nairobi calendar dates. */
export function ReportDateBar(props: RangeProps | AsAtProps) {
  if (props.mode === "as-at") {
    const { today, date, onChange } = props;
    return (
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="asat-date">As at</Label>
          <Input
            id="asat-date"
            type="date"
            value={date}
            max=""
            onChange={(e) => onChange(e.target.value || today)}
            className="w-full sm:w-44"
          />
        </div>
        <Button variant="outline" size="sm" onClick={() => onChange(today)}>
          Today
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange(presetRange("last-month", today).to)}
        >
          End of last month
        </Button>
      </div>
    );
  }

  const { today, from, to, onChange } = props;
  const preset = (p: "this-month" | "last-month" | "this-year" | "all") => {
    const r = presetRange(p, today);
    onChange(r.from, r.to);
  };
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="range-from">From</Label>
        <Input
          id="range-from"
          type="date"
          value={from}
          onChange={(e) => onChange(e.target.value, to)}
          className="w-full sm:w-44"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="range-to">To</Label>
        <Input
          id="range-to"
          type="date"
          value={to}
          onChange={(e) => onChange(from, e.target.value)}
          className="w-full sm:w-44"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => preset("this-month")}>
          This month
        </Button>
        <Button variant="outline" size="sm" onClick={() => preset("last-month")}>
          Last month
        </Button>
        <Button variant="outline" size="sm" onClick={() => preset("this-year")}>
          This year
        </Button>
        <Button variant="outline" size="sm" onClick={() => preset("all")}>
          All time
        </Button>
      </div>
    </div>
  );
}
