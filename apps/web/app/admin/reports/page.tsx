import type { Metadata } from "next";
import { adminFetch } from "../client";
import { AdminShell, TableCard, th, td, Empty, ErrorCard, fmt, Badge } from "../ui";

export const metadata: Metadata = {
  title: "제보 목록 · Mola 관리자",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type ReportItem = {
  id: string;
  user_id: string;
  type: string;
  sci_name: string;
  note: string | null;
  status: string;
  created_at: string | null;
  reviewed_at: string | null;
};
type ReportsResult = {
  total: number;
  reports: ReportItem[];
};

const statusBadge = (s: string) => {
  switch (s) {
    case "approved":
      return <Badge kind="succeeded">승인</Badge>;
    case "rejected":
      return <Badge kind="failed">거절</Badge>;
    default:
      return <Badge kind="queued">대기</Badge>;
  }
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const statusFilter = sp.status ?? "";
  const qs = statusFilter ? `?status=${statusFilter}` : "";

  const { data, status } = await adminFetch<ReportsResult>(`/v1/admin/reports${qs}`);

  if (!data || status === 0) {
    return (
      <AdminShell active="/admin/reports" title="제보 목록">
        <ErrorCard>API 서버에 연결할 수 없어요.</ErrorCard>
      </AdminShell>
    );
  }

  return (
    <AdminShell
      active="/admin/reports"
      title="사용자 제보"
      subtitle={`전체 ${data.total}건`}
    >
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {["", "pending", "approved", "rejected"].map((f) => (
          <a
            key={f}
            href={`/admin/reports${f ? `?status=${f}` : ""}`}
            style={{
              padding: "6px 14px",
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 700,
              textDecoration: "none",
              background: statusFilter === f ? "var(--navy)" : "var(--white)",
              color: statusFilter === f ? "var(--white)" : "var(--navy)",
              border: `1.5px solid ${statusFilter === f ? "var(--navy)" : "var(--line)"}`,
            }}
          >
            {f === "" ? "전체" : f === "pending" ? "대기" : f === "approved" ? "승인" : "거절"}
          </a>
        ))}
      </div>

      <TableCard>
        <thead>
          <tr>
            <th style={th}>#</th>
            <th style={th}>유형</th>
            <th style={th}>학명</th>
            <th style={th}>메모</th>
            <th style={th}>상태</th>
            <th style={th}>제보일</th>
          </tr>
        </thead>
        <tbody>
          {data.reports.length === 0 ? (
            <Empty>제보 내역이 없어요.</Empty>
          ) : (
            data.reports.map((r, i) => (
              <tr key={r.id}>
                <td style={{ ...td, color: "var(--ink-2)", fontSize: 13 }}>{i + 1}</td>
                <td style={td}>
                  <Badge>{r.type === "species" ? "생물" : "명소"}</Badge>
                </td>
                <td style={{ ...td, fontWeight: 600, fontStyle: "italic" }}>{r.sci_name}</td>
                <td style={{ ...td, fontSize: 13, color: "var(--ink-2)", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.note || "—"}
                </td>
                <td style={td}>{statusBadge(r.status)}</td>
                <td style={{ ...td, fontSize: 13, color: "var(--ink-2)" }}>
                  {fmt(r.created_at)}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </TableCard>
    </AdminShell>
  );
}
