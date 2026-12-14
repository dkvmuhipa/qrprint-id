export interface ShopOpenStatus {
  isOpen: boolean;
  reason: string | null;
  scheduleLabel: string | null;
}

export const SHOP_TIMEZONE_OPTIONS = [
  {
    id: "Asia/Jakarta",
    label: "WIB",
    region: "Sumatra, Jawa, Kalbar, Kalteng",
    offsetHours: 7,
  },
  {
    id: "Asia/Makassar",
    label: "WITA",
    region: "Bali, Kaltim/Kalsel/Kaltara, Sulawesi, NTB/NTT",
    offsetHours: 8,
  },
  {
    id: "Asia/Jayapura",
    label: "WIT",
    region: "Maluku & Papua",
    offsetHours: 9,
  },
] as const;

export type ShopTimeZoneId = (typeof SHOP_TIMEZONE_OPTIONS)[number]["id"];

export function normalizeShopTimeZone(raw?: string | null): ShopTimeZoneId {
  const clean = String(raw || "").trim();
  const found = SHOP_TIMEZONE_OPTIONS.find((opt) => opt.id === clean);
  return found ? found.id : "Asia/Makassar";
}

export function getShopTimeZoneShortLabel(
  raw?: string | null
): "WIB" | "WITA" | "WIT" {
  const id = normalizeShopTimeZone(raw);
  const found = SHOP_TIMEZONE_OPTIONS.find((opt) => opt.id === id);
  return found ? found.label : "WITA";
}

export const WEEKDAY_OPTIONS = [
  { day: 1, short: "Sen", full: "Senin" },
  { day: 2, short: "Sel", full: "Selasa" },
  { day: 3, short: "Rab", full: "Rabu" },
  { day: 4, short: "Kam", full: "Kamis" },
  { day: 5, short: "Jum", full: "Jumat" },
  { day: 6, short: "Sab", full: "Sabtu" },
  { day: 7, short: "Min", full: "Minggu" },
] as const;

const DAY_SHORT_MAP: Record<number, string> = {
  1: "Sen",
  2: "Sel",
  3: "Rab",
  4: "Kam",
  5: "Jum",
  6: "Sab",
  7: "Min",
};

const EN_WEEKDAY_TO_ISO: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function parseOpenDays(raw?: string | number[] | null): number[] {
  const tokens = Array.isArray(raw)
    ? raw.map(String)
    : String(raw || "")
        .split(",")
        .map((s) => s.trim());
  const set = new Set<number>();
  for (const tok of tokens) {
    if (!tok) continue;
    const n = Number.parseInt(tok, 10);
    if (Number.isInteger(n) && n >= 1 && n <= 7) {
      set.add(n);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/** Empty string "" represents all 7 days (Setiap hari). */
export function normalizeOpenDays(raw?: string | number[] | null): string {
  const days = parseOpenDays(raw);
  if (days.length === 0 || days.length === 7) return "";
  return days.join(",");
}

export function formatOpenDaysLabel(
  raw?: string | number[] | null
): string | null {
  const days = parseOpenDays(raw);
  if (days.length === 0 || days.length === 7) return null;

  const runs: Array<[number, number]> = [];
  let start = days[0];
  let end = days[0];
  for (let i = 1; i < days.length; i++) {
    if (days[i] === end + 1) {
      end = days[i];
    } else {
      runs.push([start, end]);
      start = days[i];
      end = days[i];
    }
  }
  runs.push([start, end]);

  return runs
    .map(([s, e]) => {
      const len = e - s + 1;
      if (len >= 3) return `${DAY_SHORT_MAP[s]}–${DAY_SHORT_MAP[e]}`;
      if (len === 2) return `${DAY_SHORT_MAP[s]}, ${DAY_SHORT_MAP[e]}`;
      return DAY_SHORT_MAP[s];
    })
    .join(", ");
}

function parseHHMM(raw?: string | null): number | null {
  const s = String(raw || "").trim();
  const m = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function getOffsetHoursForTz(tz: ShopTimeZoneId): number {
  const found = SHOP_TIMEZONE_OPTIONS.find((opt) => opt.id === tz);
  return found ? found.offsetHours : 8;
}

function getCurrentMinutesInTz(tz: ShopTimeZoneId): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const h = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10);
    const m = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
    return (h % 24) * 60 + m;
  } catch {
    const now = new Date();
    const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    return (utcMin + getOffsetHoursForTz(tz) * 60) % (24 * 60);
  }
}

function getCurrentDayOfWeekInTz(tz: ShopTimeZoneId): number {
  try {
    const shortName = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
    }).format(new Date());
    if (EN_WEEKDAY_TO_ISO[shortName]) {
      return EN_WEEKDAY_TO_ISO[shortName];
    }
  } catch {
    // fallback below
  }
  const nowLocal = new Date(
    Date.now() + getOffsetHoursForTz(tz) * 60 * 60 * 1000
  );
  const utcDay = nowLocal.getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

export function getStartOfDayInTimeZone(
  timeZone?: string | null,
  dayOffset = 0,
  referenceDate: Date = new Date()
): Date {
  const tz = normalizeShopTimeZone(timeZone);
  const offsetMs = getOffsetHoursForTz(tz) * 60 * 60 * 1000;
  const shifted = new Date(referenceDate.getTime() + offsetMs);
  const startShifted = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() + dayOffset,
    0,
    0,
    0,
    0
  );
  return new Date(startShifted - offsetMs);
}

export function getStartOfMonthInTimeZone(
  timeZone?: string | null,
  referenceDate: Date = new Date()
): Date {
  const tz = normalizeShopTimeZone(timeZone);
  const offsetMs = getOffsetHoursForTz(tz) * 60 * 60 * 1000;
  const shifted = new Date(referenceDate.getTime() + offsetMs);
  const startShifted = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    1,
    0,
    0,
    0,
    0
  );
  return new Date(startShifted - offsetMs);
}

export function evaluateShopOpenStatus(params: {
  isOpenManual?: boolean | null;
  openHour?: string | null;
  closeHour?: string | null;
  openDays?: string | null;
  timeZone?: string | null;
  closedMessage?: string | null;
}): ShopOpenStatus {
  const tz = normalizeShopTimeZone(params.timeZone);
  const tzLabel = getShopTimeZoneShortLabel(tz);
  const openStr = String(params.openHour || "").trim();
  const closeStr = String(params.closeHour || "").trim();
  const openMin = parseHHMM(openStr);
  const closeMin = parseHHMM(closeStr);
  const daysLabel = formatOpenDaysLabel(params.openDays);
  const hoursLabel =
    openMin !== null && closeMin !== null
      ? `${openStr} – ${closeStr} ${tzLabel}`
      : null;
  const scheduleLabel =
    daysLabel && hoursLabel
      ? `${daysLabel} · ${hoursLabel}`
      : daysLabel
      ? `Buka ${daysLabel}`
      : hoursLabel;
  const customMsg = String(params.closedMessage || "").trim();

  if (params.isOpenManual === false) {
    return {
      isOpen: false,
      reason:
        customMsg ||
        (scheduleLabel
          ? `Toko sedang tutup sementara (jadwal operasional ${scheduleLabel}).`
          : "Toko sedang tutup sementara. Silakan kembali beberapa saat lagi."),
      scheduleLabel,
    };
  }

  const openDaysList = parseOpenDays(params.openDays);
  const hasDayRestriction = openDaysList.length > 0 && openDaysList.length < 7;
  const nowMin = getCurrentMinutesInTz(tz);
  const isOvernight = openMin !== null && closeMin !== null && openMin > closeMin;

  if (hasDayRestriction) {
    const todayDow = getCurrentDayOfWeekInTz(tz);
    const effectiveDow =
      isOvernight && closeMin !== null && nowMin < closeMin
        ? todayDow === 1
          ? 7
          : todayDow - 1
        : todayDow;

    if (!openDaysList.includes(effectiveDow)) {
      return {
        isOpen: false,
        reason:
          customMsg ||
          `Toko tutup hari ini. Jadwal operasional: ${scheduleLabel}.`,
        scheduleLabel,
      };
    }
  }

  if (openMin !== null && closeMin !== null && openMin !== closeMin) {
    const isWithin =
      openMin < closeMin
        ? nowMin >= openMin && nowMin < closeMin
        : nowMin >= openMin || nowMin < closeMin; // overnight schedule

    if (!isWithin) {
      return {
        isOpen: false,
        reason:
          customMsg ||
          `Toko sedang tutup. Jam operasional cetak mandiri: ${scheduleLabel}.`,
        scheduleLabel,
      };
    }
  }

  return {
    isOpen: true,
    reason: null,
    scheduleLabel,
  };
}
