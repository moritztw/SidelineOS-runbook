import type { PluginLaufzeitKontext, ResourceGrantRecord } from '@sidelineos/plugin-sdk';
import type {
  AttendanceSummaryData,
  BlockDefinition,
  CouplingMode,
  EventSnapshot,
  RunbookBadgeSummary,
  RunbookKind,
  RunbookRecord,
  SlotCoupling,
} from '../domain/types';

export interface RunbookBootstrapData {
  scopeType: 'user' | 'space';
  scopeId: string;
  effectiveRole: string | null;
  userTags: string[];
  isReadOnly: boolean;
  runbooks: RunbookRecord[];
  blockDefinitions: BlockDefinition[];
}

export interface PdfmeTemplateInfo {
  id: string;
  name: string;
  description?: string;
  scopeType: 'user' | 'space';
  targetModules: string[];
  pageCount: number;
}

/**
 * Optionaler Transport-Override für die lokale AI-Studio-Host-Vorschau,
 * damit exakt derselbe API-Client ohne Netzwerk-Stubs gegen `backendPlugin.handleRequest` läuft.
 */
export type RunbookFetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

function getFetch(): RunbookFetchImpl {
  const host = globalThis as Record<string, unknown>;
  if (typeof host.__SIDELINEOS_RUNBOOK_FETCH__ === 'function') {
    return host.__SIDELINEOS_RUNBOOK_FETCH__ as RunbookFetchImpl;
  }
  return (input, init) => fetch(input, { credentials: 'include', ...init });
}

export function getRunbookApiBase(ctx: PluginLaufzeitKontext): string {
  if (ctx.activeScope.type === 'space' && ctx.space?.id) {
    return `/api/v3/plugins/runbook/spaces/${encodeURIComponent(ctx.space.id)}`;
  }
  return `/api/v3/plugins/runbook/me`;
}

export function getPdfmeApiBase(
  ctx: PluginLaufzeitKontext,
  forceUserFallback = false
): string {
  if (!forceUserFallback && ctx.activeScope.type === 'space' && ctx.space?.id) {
    return `/api/v3/plugins/pdfme/spaces/${encodeURIComponent(ctx.space.id)}/export`;
  }
  return `/api/v3/plugins/pdfme/me/export`;
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await getFetch()(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  let parsed: unknown = null;
  let validJson = false;
  try {
    parsed = await res.json();
    validJson = parsed !== null && typeof parsed === 'object';
  } catch {
    validJson = false;
  }
  const data = (validJson ? parsed : {}) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.fehler === 'string' ? data.fehler : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  if (!validJson) {
    throw new Error('Ungültige Server-Antwort (kein JSON).');
  }
  return data as T;
}

export const runbookApi = {
  bootstrap(ctx: PluginLaufzeitKontext): Promise<RunbookBootstrapData> {
    return jsonRequest<RunbookBootstrapData>(`${getRunbookApiBase(ctx)}/bootstrap`);
  },

  getByEvent(
    ctx: PluginLaufzeitKontext,
    eventId: string
  ): Promise<{ runbook: RunbookRecord | null; eventUri: string }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/by-event/${encodeURIComponent(eventId)}`);
  },

  createRunbook(
    ctx: PluginLaufzeitKontext,
    payload: {
      kind?: RunbookKind;
      title?: string;
      subtitle?: string;
      templateCategory?: string;
      startTime?: string;
      endTime?: string | null;
      templateId?: string;
      draftId?: string;
      eventUri?: string | null;
      eventSnapshot?: EventSnapshot | null;
    }
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateRunbook(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    patch: Partial<RunbookRecord>
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteRunbook(ctx: PluginLaufzeitKontext, runbookId: string): Promise<{ deleted: boolean }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}`, {
      method: 'DELETE',
    });
  },

  patchSlot(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    slotId: string,
    patch: Record<string, unknown>
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(
      `${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/slots/${encodeURIComponent(slotId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  },

  patchMetaBlock(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    blockId: string,
    patch: Record<string, unknown>
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(
      `${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/meta-blocks/${encodeURIComponent(blockId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  },

  addCoupling(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    payload: {
      targetSlotId: string;
      dependsOnSlotId: string;
      mode: CouplingMode;
      label?: string;
    }
  ): Promise<{ runbook: RunbookRecord; coupling?: SlotCoupling }> {
    return jsonRequest(
      `${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/couplings`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  removeCoupling(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    couplingId: string
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(
      `${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/couplings/${encodeURIComponent(couplingId)}`,
      { method: 'DELETE' }
    );
  },

  saveAsTemplate(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    payload: { title?: string; templateCategory?: string }
  ): Promise<{ runbook: RunbookRecord }> {
    return jsonRequest(
      `${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/save-as-template`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  saveBlockDefinition(
    ctx: PluginLaufzeitKontext,
    payload: Partial<BlockDefinition>
  ): Promise<{ blockDefinition: BlockDefinition }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/block-definitions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteBlockDefinition(
    ctx: PluginLaufzeitKontext,
    defId: string
  ): Promise<{ deleted: boolean }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/block-definitions/${encodeURIComponent(defId)}`, {
      method: 'DELETE',
    });
  },

  importJson(
    ctx: PluginLaufzeitKontext,
    json: string,
    conflictMode: 'create' | 'update' = 'create'
  ): Promise<{
    kind: 'runbook' | 'block' | 'pack';
    importedBlocks: BlockDefinition[];
    importedRunbooks: RunbookRecord[];
  }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/import`, {
      method: 'POST',
      body: JSON.stringify({ json, conflictMode }),
    });
  },

  listGrants(
    ctx: PluginLaufzeitKontext,
    runbookId: string
  ): Promise<{ grants: ResourceGrantRecord[] }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/grants`);
  },

  addGrant(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    grantee: string,
    permission: 'read' | 'comment' | 'write' = 'read'
  ): Promise<{ grant: ResourceGrantRecord }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/grants`, {
      method: 'POST',
      body: JSON.stringify({ grantee, permission }),
    });
  },

  revokeGrant(
    ctx: PluginLaufzeitKontext,
    runbookId: string,
    grantee: string
  ): Promise<{ revoked: boolean }> {
    return jsonRequest(`${getRunbookApiBase(ctx)}/runbooks/${encodeURIComponent(runbookId)}/grants`, {
      method: 'DELETE',
      body: JSON.stringify({ grantee }),
    });
  },
};

// --- 25ms-Coalescing-Batcher für Calendar Event-Card Badges (verhindert N+1) ---

interface PendingBadgeRequest {
  eventUri: string;
  resolve: (summary: RunbookBadgeSummary) => void;
  reject: (err: unknown) => void;
}

const badgeQueues = new Map<
  string,
  { timer: ReturnType<typeof setTimeout> | null; ctx: PluginLaufzeitKontext; items: PendingBadgeRequest[] }
>();

export function fetchEventBadgeSummaryCoalesced(
  ctx: PluginLaufzeitKontext,
  eventUri: string
): Promise<RunbookBadgeSummary> {
  const base = getRunbookApiBase(ctx);
  return new Promise((resolve, reject) => {
    let queue = badgeQueues.get(base);
    if (!queue) {
      queue = { timer: null, ctx, items: [] };
      badgeQueues.set(base, queue);
    }
    queue.ctx = ctx;
    queue.items.push({ eventUri, resolve, reject });

    if (!queue.timer) {
      queue.timer = setTimeout(async () => {
        const batch = queue!.items.splice(0, queue!.items.length);
        queue!.timer = null;
        const uniqueUris = Array.from(new Set(batch.map((b) => b.eventUri)));
        try {
          const data = await jsonRequest<{ summaries: Record<string, RunbookBadgeSummary> }>(
            `${base}/entities/summary`,
            {
              method: 'POST',
              body: JSON.stringify({ eventUris: uniqueUris }),
            }
          );
          for (const req of batch) {
            req.resolve(
              data.summaries[req.eventUri] ?? {
                eventUri: req.eventUri,
                eventId: req.eventUri,
                hasRunbook: false,
                slotCount: 0,
                checklistDone: 0,
                checklistTotal: 0,
              }
            );
          }
        } catch (err) {
          for (const req of batch) req.reject(err);
        }
      }, 25);
    }
  });
}

// --- Lose gekoppelter Attendance-Adapter (stilles Fallback bei 404/403) ---

export async function fetchAttendanceSummary(
  ctx: PluginLaufzeitKontext,
  eventId: string | null
): Promise<AttendanceSummaryData> {
  if (!eventId || ctx.activeScope.type !== 'space' || !ctx.space?.id) {
    return { available: false, acceptedCount: 0, maybeCount: 0, declinedCount: 0, openCount: 0, byTag: {} };
  }
  try {
    const url = `/api/v3/plugins/attendance/spaces/${encodeURIComponent(ctx.space.id)}/entities/${encodeURIComponent(eventId)}`;
    const res = await getFetch()(url, { method: 'GET' });
    if (!res.ok) {
      return { available: false, acceptedCount: 0, maybeCount: 0, declinedCount: 0, openCount: 0, byTag: {} };
    }
    const data = (await res.json()) as Record<string, unknown>;
    const summary = (data.summary ?? data) as Record<string, unknown>;
    const byTagRaw = (data.byTag ?? summary.byTag ?? {}) as Record<
      string,
      { accepted: number; total: number }
    >;
    return {
      available: true,
      eventUri: `sideline://calendar/event/${eventId}`,
      acceptedCount: Number(summary.acceptedCount ?? 0),
      maybeCount: Number(summary.maybeCount ?? 0),
      declinedCount: Number(summary.declinedCount ?? 0),
      openCount: Number(summary.openCount ?? 0),
      byTag: byTagRaw,
    };
  } catch {
    return { available: false, acceptedCount: 0, maybeCount: 0, declinedCount: 0, openCount: 0, byTag: {} };
  }
}

// --- Lose gekoppelter pdfme Export-Adapter (Option A Direkt-PDF & Option C Handoff inkl. /me-Fallback) ---

export const pdfmeApi = {
  async listTemplates(ctx: PluginLaufzeitKontext): Promise<{ available: boolean; templates: PdfmeTemplateInfo[] }> {
    try {
      const res = await getFetch()(`${getPdfmeApiBase(ctx)}/templates?module=runbook`, {
        method: 'GET',
      });
      if (!res.ok) return { available: false, templates: [] };
      const data = (await res.json()) as { templates?: PdfmeTemplateInfo[] };
      return { available: true, templates: data.templates ?? [] };
    } catch {
      return { available: false, templates: [] };
    }
  },

  async renderDirectPdf(
    ctx: PluginLaufzeitKontext,
    templateId: string,
    fileName: string,
    inputs: Record<string, unknown>[]
  ): Promise<{ ok: boolean; blobUrl?: string; message?: string }> {
    const res = await getFetch()(
      `${getPdfmeApiBase(ctx)}/templates/${encodeURIComponent(templateId)}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, inputs }),
      }
    );
    if (!res.ok) {
      return { ok: false, message: `PDF-Erstellung fehlgeschlagen (HTTP ${res.status}).` };
    }
    void getFetch()(`${getRunbookApiBase(ctx)}/metrics/pdfme-export`, { method: 'POST' }).catch(() => {});
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/pdf')) {
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      return { ok: true, blobUrl };
    }
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    return { ok: true, message: json.message ?? `PDF „${fileName}.pdf“ erzeugt.` };
  },

  async createHandoff(
    ctx: PluginLaufzeitKontext,
    templateId: string,
    fileName: string,
    inputs: Record<string, unknown>[]
  ): Promise<{ ok: boolean; handoffId?: string; redirectPath?: string; message?: string }> {
    const attempt = async (forceUser: boolean) =>
      getFetch()(`${getPdfmeApiBase(ctx, forceUser)}/handoffs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceModule: 'runbook',
          templateId,
          fileName,
          inputs,
        }),
      });

    let res = await attempt(false);
    // Automatischer /me-Fallback bei archiviertem oder gesperrtem Space (409/423)
    if (res.status === 409 || res.status === 423) {
      res = await attempt(true);
    }
    if (!res.ok) {
      return { ok: false, message: `Übergabe an pdfme fehlgeschlagen (HTTP ${res.status}).` };
    }
    const data = (await res.json().catch(() => ({}))) as {
      handoffId?: string;
      redirectPath?: string;
      message?: string;
    };
    return {
      ok: true,
      handoffId: data.handoffId,
      redirectPath:
        data.redirectPath ??
        (ctx.space?.id
          ? `/spaces/${ctx.space.id}/modules/pdfme?handoff=${data.handoffId ?? ''}`
          : `/me/modules/pdfme?handoff=${data.handoffId ?? ''}`),
      message: data.message,
    };
  },
};
