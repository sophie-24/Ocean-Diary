import { adminFetch } from "../client";
import { AdminShell, Badge, Empty, ErrorCard, Pager, TableCard, fmt, td, th } from "../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI 식별 로그 · Mola 관리자", robots: { index: false, follow: false } };

type Outcome = "correct" | "other" | "manual" | "unidentified" | "undecided";
type Row = {
  id: string; user_id: string; email: string | null; status: string; provider: string | null;
  model_version: string | null; error_code: string | null; created_at: string | null;
  duration_ms: number | null; queue_ms: number | null; photo_url: string | null;
  candidates: { rank: number; name: string | null; confidence: string | null }[];
  outcome: Outcome; chosen_species: string | null; wait_ms: number | null; dwell_ms: number | null;
};
const PAGE = 30;

const OUTCOME: Record<Outcome, { label: string; kind: string }> = {
  correct: { label: "AI 1순위 맞음", kind: "succeeded" },
  other: { label: "AI 다른 후보", kind: "running" },
  manual: { label: "AI 틀림 · 직접 고름", kind: "failed" },
  unidentified: { label: "이름 없이 저장", kind: "queued" },
  undecided: { label: "선택 안 함", kind: "" },
};

const sec = (ms: number | null | undefined) => (ms != null ? `${(ms / 1000).toFixed(1)}초` : "—");
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

export default async function IdentificationsPage({ searchParams }: { searchParams: Promise<{ status?: string; outcome?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const qs = new URLSearchParams({ limit: String(PAGE), offset: String((page - 1) * PAGE) });
  if (sp.status) qs.set("status", sp.status);
  if (sp.outcome) qs.set("outcome", sp.outcome);
  const { status, data } = await adminFetch<{ total: number; statuses: string[]; outcomes_30d?: Partial<Record<Outcome, number>>; items: Row[] }>(
    `/v1/admin/identifications?${qs}`,
  );

  const chip = (active: boolean) => ({
    padding: "7px 14px", borderRadius: 999, fontSize: 13.5, fontWeight: 700, textDecoration: "none",
    border: "1px solid var(--line)", background: active ? "var(--blue-600)" : "#fff", color: active ? "#fff" : "var(--ink)",
  });
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status: sp.status, outcome: sp.outcome, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/identifications?${s}` : "/admin/identifications";
  };

  const o = data?.outcomes_30d ?? {};
  const decided = (o.correct ?? 0) + (o.other ?? 0) + (o.manual ?? 0) + (o.unidentified ?? 0);

  return (
    <AdminShell
      active="/admin/identifications"
      title="AI 식별 로그"
      subtitle="사진 한 장당 한 줄이에요. 사진, AI 후보, 사용자가 고른 결과, 기다린 시간과 화면에 머문 시간을 보여줘요."
    >
      {data ? (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
          {[
            ["최근 30일 정확도 (1순위 맞음)", pct(o.correct ?? 0, decided)],
            ["후보 안에 정답 (1~3순위)", pct((o.correct ?? 0) + (o.other ?? 0), decided)],
            ["AI 틀림 · 직접 고름", pct(o.manual ?? 0, decided)],
            ["선택까지 간 사진", `${decided}장 / 선택 안 함 ${o.undecided ?? 0}장`],
          ].map(([k, v]) => (
            <div key={k} style={{ padding: "12px 16px", borderRadius: 14, background: "#fff", border: "1px solid var(--line)", minWidth: 180 }}>
              <div style={{ fontSize: 12.5, color: "var(--ink-2)" }}>{k}</div>
              <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{v}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <a href={link({ status: undefined })} style={chip(!sp.status)}>상태 전체</a>
        {(data?.statuses ?? []).map((s) => (
          <a key={s} href={link({ status: s })} style={chip(sp.status === s)}>{s}</a>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <a href={link({ outcome: undefined })} style={chip(!sp.outcome)}>선택 전체</a>
        {(Object.keys(OUTCOME) as Outcome[]).map((k) => (
          <a key={k} href={link({ outcome: k })} style={chip(sp.outcome === k)}>{OUTCOME[k].label}</a>
        ))}
      </div>

      {!data ? (
        <ErrorCard>목록을 불러오지 못했어요. (상태 {status})</ErrorCard>
      ) : (
        <>
          <TableCard>
            <thead>
              <tr>
                {["시각", "사진", "사용자", "AI 후보", "사용자 선택", "AI 처리", "기다린 시간", "결과 화면 체류", "상태 / 오류"].map((h) => (
                  <th key={h} style={th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? <Empty>식별 기록이 없어요.</Empty> : null}
              {data.items.map((j) => {
                const out = OUTCOME[j.outcome] ?? OUTCOME.undecided;
                return (
                  <tr key={j.id}>
                    <td style={td}>{fmt(j.created_at)}</td>
                    <td style={td}>
                      {j.photo_url ? (
                        <a href={j.photo_url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={j.photo_url} alt="사용자 사진" style={{ width: 88, height: 66, objectFit: "cover", borderRadius: 8, display: "block" }} />
                        </a>
                      ) : (
                        <span style={{ color: "var(--ink-2)", fontSize: 12 }}>삭제됨</span>
                      )}
                    </td>
                    <td style={td}>
                      <a href={`/admin/users/${j.user_id}`} style={{ color: "var(--blue-600)", fontWeight: 600 }}>{j.email ?? j.user_id.slice(0, 8)}</a>
                    </td>
                    <td style={td}>
                      {j.candidates?.length ? (
                        j.candidates.map((c) => (
                          <div key={c.rank} style={{ whiteSpace: "nowrap" }}>
                            {c.rank}. {c.name ?? "—"} <span style={{ color: "var(--ink-2)", fontSize: 12 }}>({c.confidence ?? "—"})</span>
                          </div>
                        ))
                      ) : (
                        <span style={{ color: "var(--ink-2)" }}>후보 없음</span>
                      )}
                    </td>
                    <td style={td}>
                      <Badge kind={out.kind}>{out.label}</Badge>
                      {j.chosen_species ? <div style={{ marginTop: 4, fontWeight: 700 }}>{j.chosen_species}</div> : null}
                    </td>
                    <td style={td}>
                      {sec(j.duration_ms)}
                      {j.queue_ms != null && j.queue_ms > 1000 ? <div style={{ color: "var(--ink-2)", fontSize: 12 }}>대기열 {sec(j.queue_ms)}</div> : null}
                    </td>
                    <td style={td}>{sec(j.wait_ms)}</td>
                    <td style={td}>{sec(j.dwell_ms)}</td>
                    <td style={td}>
                      <Badge kind={j.status}>{j.status}</Badge>
                      {j.error_code ? <div style={{ marginTop: 4, fontSize: 12 }}>{j.error_code}</div> : null}
                      <div style={{ color: "var(--ink-2)", fontSize: 11.5, marginTop: 4 }}>{j.model_version ?? j.provider ?? ""}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableCard>
          <p style={{ color: "var(--ink-2)", fontSize: 12.5, marginTop: 10 }}>
            AI 처리 = 서버가 AI 응답을 받기까지. 기다린 시간 = 사용자가 결과를 보기 전 로딩을 본 시간. 결과 화면 체류 = 결과가 보인 뒤 고르기까지.
            시간 값은 새 앱 버전부터 쌓여요. 사진 링크는 10분 뒤 만료되고, 저장하지 않은 사진은 7일 뒤 지워져요.
          </p>
          <Pager basePath="/admin/identifications" query={{ status: sp.status, outcome: sp.outcome }} page={page} pageSize={PAGE} total={data.total} />
        </>
      )}
    </AdminShell>
  );
}
