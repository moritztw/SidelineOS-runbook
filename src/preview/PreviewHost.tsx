import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Film,
  LayoutDashboard,
  Moon,
  Paperclip,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  OpenEntityPickerOptions,
  PickableEntityItem,
  PluginBackendKontext,
  PluginLaufzeitKontext,
  PluginSearchResultItem,
  ResourceGrantRecord,
  ResolvedEntitySummary,
  SpaceRolle,
  SpaceStatus,
} from '@sidelineos/plugin-sdk';
import runbookPlugin from '../client/index';
import { backendPlugin } from '../server/index';
import { createInMemoryRunbookDb } from './inMemoryDb';

type EmbedMode = 'chip' | 'card' | 'embed';

interface SimulatedPersona {
  id: string;
  label: string;
  uuid: string;
  name: string;
  role: SpaceRolle;
  tags: string[];
}

const PERSONAS: SimulatedPersona[] = [
  { id: 'hc', label: 'Head Coach (Admin)', uuid: 'user-hc', name: 'Coach Weber (HC)', role: 'SPACE_ADMIN', tags: ['Offense', 'Defense', 'Linemen'] },
  { id: 'oc', label: 'Offense Coach (Staff)', uuid: 'user-oc', name: 'Coach Klein (OC)', role: 'STAFF', tags: ['Offense'] },
  { id: 'dc', label: 'Defense Coach (Staff)', uuid: 'user-dc', name: 'Coach Brandt (DC)', role: 'STAFF', tags: ['Defense'] },
  { id: 'player', label: 'Spieler Offense (Member)', uuid: 'user-player', name: 'Lukas Meyer (#12)', role: 'MEMBER', tags: ['Offense'] },
  { id: 'guest', label: 'Gast (Lesemodus)', uuid: 'user-guest', name: 'Gast-Beobachter', role: 'GUEST', tags: [] },
];

const PICKABLE_ECOSYSTEM_ENTITIES = [
  {
    uri: 'sideline://playbook/play/play-mesh-1',
    kind: 'item' as const,
    pluginId: 'playbook',
    entityType: 'play',
    id: 'play-mesh-1',
    title: 'Playbook: Trips Right – Mesh',
    subtitle: '11 Personnel · Shotgun · Pass',
  },
  {
    uri: 'sideline://playbook/play/play-smash-rz',
    kind: 'item' as const,
    pluginId: 'playbook',
    entityType: 'play',
    id: 'play-smash-rz',
    title: 'Playbook: Redzone Smash Concept',
    subtitle: 'Redzone · High-Low Read',
  },
  {
    uri: 'sideline://video/reel/reel-redzone-12',
    kind: 'item' as const,
    pluginId: 'video',
    entityType: 'reel',
    id: 'reel-redzone-12',
    title: 'Video: Falcons Redzone Scouting (14 Clips)',
    subtitle: 'FilmRoom · Markierte Telestrationen',
  },
  {
    uri: 'sideline://drills/drill/drill-gauntlet-wr',
    kind: 'item' as const,
    pluginId: 'drills',
    entityType: 'drill',
    id: 'drill-gauntlet-wr',
    title: 'Drill: WR Ball-Security Gauntlet',
    subtitle: 'Offense · 8 Min · 2 Stationen',
  },
];

const DEMO_CALENDAR_EVENTS = [
  {
    eventId: 'evt-training-di',
    eventUri: 'sideline://calendar/event/evt-training-di',
    title: 'Mannschaftstraining · Redzone Fokus',
    category: 'Training',
    location: 'Stadion Nebenplatz 1 · Kabine 3',
    startTime: '18:30',
    endTime: '20:15',
    startsAt: '2026-12-22T18:30:00',
  },
  {
    eventId: 'evt-gameday-sa',
    eventUri: 'sideline://calendar/event/evt-gameday-sa',
    title: 'Auswärtsspiel: Lions @ Falcons',
    category: 'Spieltag',
    location: 'Falcons Arena · Gästekabine B',
    startTime: '11:30',
    endTime: '18:00',
    startsAt: '2026-12-26T11:30:00',
  },
];

interface AttachedEmbedItem {
  uri: string;
  entityType: string;
  id: string;
  mode: EmbedMode;
}

export function PreviewHost() {
  const dbRef = useRef(createInMemoryRunbookDb(true));
  const grantsRef = useRef<ResourceGrantRecord[]>([]);

  const [hostSurface, setHostSurface] = useState<'app' | 'calendar' | 'home'>('app');
  const [scopeType, setScopeType] = useState<'space' | 'user'>('space');
  const [personaId, setPersonaId] = useState<string>('hc');
  const [spaceStatus, setSpaceStatus] = useState<SpaceStatus>('ACTIVE');
  const [darkMode, setDarkMode] = useState(false);
  const [activeView, setActiveView] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('evt-training-di');
  const [pickerState, setPickerState] = useState<OpenEntityPickerOptions | null>(null);
  const [pickableRunbooks, setPickableRunbooks] = useState<readonly PickableEntityItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchHits, setSearchHits] = useState<PluginSearchResultItem[]>([]);
  const [homeResolved, setHomeResolved] = useState<ResolvedEntitySummary | null>(null);
  const [hostToast, setHostToast] = useState<string | null>(null);

  // Simulierte explizit an einen Kalender-Termin angehängte Entities (wie Playbook/Video)
  const [eventAttachments, setEventAttachments] = useState<Record<string, AttachedEmbedItem[]>>({
    'evt-training-di': [
      {
        uri: 'sideline://runbook/plan/rb_training_w12',
        entityType: 'plan',
        id: 'rb_training_w12',
        mode: 'embed',
      },
    ],
    'evt-gameday-sa': [],
  });
  const [resolvedMap, setResolvedMap] = useState<Record<string, ResolvedEntitySummary>>({});
  const [runbookPickerOpen, setRunbookPickerOpen] = useState(false);

  const persona = PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0];
  const isReadOnly =
    scopeType === 'space' &&
    (spaceStatus === 'ARCHIVED' || spaceStatus === 'LOCKED' || persona.role === 'GUEST');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const backendCtx = useMemo<PluginBackendKontext>(() => {
    const dummyStorage = {
      nodeId: 'local-preview',
      quotaBytes: null,
      usedBytes: 0,
      softLimitPercent: 80,
      auslastungProzent: null,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    };

    const spaceObj =
      scopeType === 'space'
        ? {
            id: 'space-herren',
            parentSpaceId: 'space-club',
            rootSpaceId: 'space-club',
            depth: 1 as const,
            slug: 'lions-herren',
            name: 'Lions Herren I',
            kind: 'team' as const,
            description: 'Herren-Kader 1. Mannschaft',
            accentColor: '#1e3a8a',
            visibility: 'org' as const,
            joinPolicy: 'invite_only' as const,
            memberListVisibility: 'members' as const,
            status: spaceStatus,
            inheritParentAdmins: true,
            storageMode: 'own' as const,
            speicher: dummyStorage,
            metadata: {},
            createdAt: '2026-01-01T00:00:00Z',
          }
        : null;

    return {
      pluginId: 'runbook',
      manifest: backendPlugin.manifest,
      locale: 'de',
      activeScope:
        scopeType === 'space'
          ? { type: 'space', id: 'space-herren', spaceId: 'space-herren' }
          : { type: 'user', id: persona.uuid },
      space: spaceObj,
      spaceBreadcrumbs: spaceObj
        ? [
            { id: 'space-club', slug: 'lions', name: 'Lions Verein', kind: 'club', depth: 0 },
            { id: 'space-herren', slug: 'lions-herren', name: 'Lions Herren I', kind: 'team', depth: 1 },
          ]
        : [],
      effectiveRole: scopeType === 'space' ? persona.role : null,
      isReadOnly,
      lockInfo:
        spaceStatus === 'LOCKED'
          ? { ownerNode: 'backup-node-01', expiresAt: '2026-12-22T02:00:00Z' }
          : null,
      user: {
        uuid: persona.uuid,
        benutzername: persona.id,
        vollerName: persona.name,
        email: `${persona.id}@lions.example`,
        istSysadmin: persona.id === 'hc',
        accountStatus: 'ACTIVE',
        preferredLocale: 'de',
        metadata: {},
        erstelltAm: '2026-01-01T00:00:00Z',
      },
      userTags: persona.tags,
      memberSpaces: [
        {
          spaceId: 'space-herren',
          parentSpaceId: 'space-club',
          rootSpaceId: 'space-club',
          depth: 1,
          slug: 'lions-herren',
          name: 'Lions Herren I',
          kind: 'team',
          accentColor: '#1e3a8a',
          status: spaceStatus,
          effectiveRole: persona.role,
          inheritedFromAncestor: false,
          tags: persona.tags,
        },
        {
          spaceId: 'space-u19',
          parentSpaceId: 'space-club',
          rootSpaceId: 'space-club',
          depth: 1,
          slug: 'lions-u19',
          name: 'Lions U19 Jugend',
          kind: 'team',
          accentColor: '#15803d',
          status: 'ACTIVE',
          effectiveRole: persona.role === 'SPACE_ADMIN' || persona.role === 'STAFF' ? 'STAFF' : 'MEMBER',
          inheritedFromAncestor: false,
          tags: ['Offense'],
        },
      ],
      db: dbRef.current,
      hasPermission: () => true,
      hasApprovedCapability: () => false,
      grants: {
        async grant(input) {
          const rec: ResourceGrantRecord = {
            id: `gr_${Date.now().toString(36)}`,
            pluginId: 'runbook',
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            ownerPrincipal:
              scopeType === 'space' ? 'space:space-herren' : `user:${persona.uuid}`,
            granteePrincipal: input.grantee,
            permission: input.permission ?? 'read',
            grantedBy: persona.uuid,
            expiresAt: input.expiresAt ?? null,
            createdAt: new Date().toISOString(),
          };
          grantsRef.current.push(rec);
          return rec;
        },
        async revoke(input) {
          const before = grantsRef.current.length;
          grantsRef.current = grantsRef.current.filter(
            (g) =>
              !(
                g.resourceType === input.resourceType &&
                g.resourceId === input.resourceId &&
                g.granteePrincipal === input.grantee
              )
          );
          return grantsRef.current.length < before;
        },
        async listForResource(resourceType, resourceId) {
          return grantsRef.current.filter(
            (g) => g.resourceType === resourceType && g.resourceId === resourceId
          );
        },
        async listAccessibleForCurrentUser(resourceType) {
          return grantsRef.current.filter(
            (g) => !resourceType || g.resourceType === resourceType
          );
        },
        async canCurrentUserAccess(resourceType, resourceId) {
          return grantsRef.current.some(
            (g) => g.resourceType === resourceType && g.resourceId === resourceId
          );
        },
      },
      metrics: {
        async increment() {},
      },
    };
  }, [scopeType, persona, spaceStatus, isReadOnly]);

  const fetchContextRef = useRef({ backendCtx, scopeType, spaceStatus });
  fetchContextRef.current = { backendCtx, scopeType, spaceStatus };

  const previewFetchImpl = useRef<((url: string, init?: RequestInit) => Promise<Response>) | null>(
    null
  );
  if (!previewFetchImpl.current) {
    previewFetchImpl.current = async (url: string, init?: RequestInit) => {
      const { backendCtx: currCtx, scopeType: currScope, spaceStatus: currStatus } =
        fetchContextRef.current;
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      // 1. Echtes SidelineOS-runbook Backend-Plugin
      const rbMatch = /^\/api\/v3\/plugins\/runbook\/(?:me|spaces\/[^/]+)(\/.*)$/.exec(url);
      if (rbMatch && backendPlugin.handleRequest) {
        const res = await backendPlugin.handleRequest(
          {
            method,
            path: rbMatch[1],
            scope: currScope,
            params: {},
            query: {},
            body,
          },
          currCtx
        );
        return new Response(JSON.stringify(res.body ?? {}), {
          status: res.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 2. Lose gekoppeltes Attendance-Plugin
      if (url.includes('/api/v3/plugins/attendance/')) {
        return new Response(
          JSON.stringify({
            acceptedCount: 34,
            maybeCount: 4,
            declinedCount: 3,
            openCount: 5,
            byTag: {
              Offense: { accepted: 15, total: 18 },
              Defense: { accepted: 13, total: 17 },
              Linemen: { accepted: 10, total: 12 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // 3. Lose gekoppeltes pdfme Export-Plugin
      if (url.includes('/api/v3/plugins/pdfme/')) {
        if (url.includes('/export/templates?module=runbook')) {
          return new Response(
            JSON.stringify({
              module: 'runbook',
              templates: [
                {
                  id: 'tpl-pdf-master',
                  name: 'Lions Sideline Master-Plan (A4 Quer)',
                  scopeType: 'space',
                  targetModules: ['runbook'],
                  pageCount: 1,
                },
                {
                  id: 'tpl-pdf-kabine',
                  name: 'Kabinen- & Spieler-Aushang (A4 Hoch)',
                  scopeType: 'space',
                  targetModules: ['runbook'],
                  pageCount: 1,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/render')) {
          return new Response(
            JSON.stringify({
              message: `pdfme Direkt-PDF simuliert (${body?.fileName ?? 'runbook'}.pdf · ${
                (body?.inputs?.[0]?.timelineTable as unknown[] | undefined)?.length ?? 0
              } Timeline-Zeilen übergeben).`,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/handoffs')) {
          if (url.includes('/spaces/') && (currStatus === 'ARCHIVED' || currStatus === 'LOCKED')) {
            return new Response(JSON.stringify({ fehler: 'Space schreibgeschützt' }), {
              status: 409,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(
            JSON.stringify({
              handoffId: `hnd_${Date.now().toString(36)}`,
              message: `pdfme Handoff erstellt (${
                url.includes('/me/') ? '/me-Fallback bei gesperrtem Space aktiv' : 'Space-Kontext'
              }) – bereit im Ausfüll-Editor.`,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      return new Response(JSON.stringify({ fehler: 'Unbekannte Route' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  }
  (globalThis as Record<string, unknown>).__SIDELINEOS_RUNBOOK_FETCH__ = previewFetchImpl.current;

  useEffect(() => {
    const host = globalThis as Record<string, unknown>;
    host.__SIDELINEOS_RUNBOOK_FETCH__ = previewFetchImpl.current;
    return () => {
      if (host.__SIDELINEOS_RUNBOOK_FETCH__ === previewFetchImpl.current) {
        delete host.__SIDELINEOS_RUNBOOK_FETCH__;
      }
    };
  }, []);

  const frontendCtx = useMemo<PluginLaufzeitKontext>(() => {
    const apiBaseUrl =
      scopeType === 'space'
        ? '/api/v3/plugins/runbook/spaces/space-herren'
        : '/api/v3/plugins/runbook/me';
    return {
      pluginId: 'runbook',
      locale: 'de',
      apiBaseUrl,
      apiFetch: async (subPfad: string, init?: RequestInit) => {
        const host = globalThis as Record<string, unknown>;
        const fn = host.__SIDELINEOS_RUNBOOK_FETCH__ as
          | ((u: string, i?: RequestInit) => Promise<Response>)
          | undefined;
        const fullUrl = `${apiBaseUrl}${subPfad.startsWith('/') ? subPfad : `/${subPfad}`}`;
        return fn ? fn(fullUrl, init) : fetch(fullUrl, init);
      },
      activeScope: backendCtx.activeScope,
      space: backendCtx.space,
      spaceBreadcrumbs: backendCtx.spaceBreadcrumbs,
      effectiveRole: backendCtx.effectiveRole,
      isReadOnly: backendCtx.isReadOnly,
      lockInfo: backendCtx.lockInfo,
      user: backendCtx.user,
      userTags: backendCtx.userTags,
      memberSpaces: backendCtx.memberSpaces,
      activeView,
      navigateToView: (seg: string) => {
        setActiveView(seg);
        setHostSurface('app');
      },
      navigateToUri: (uri: string) => {
        const planMatch = /^sideline:\/\/runbook\/plan\/([a-zA-Z0-9._-]+)$/.exec(uri);
        if (planMatch) {
          setActiveView(`/plan/${planMatch[1]}`);
          setHostSurface('app');
          return true;
        }
        const evMatch = /^sideline:\/\/calendar\/event\/([a-zA-Z0-9._-]+)$/.exec(uri);
        if (evMatch) {
          setSelectedEventId(evMatch[1]);
          setHostSurface('calendar');
          return true;
        }
        setHostToast(`Deep-Link ausgelöst: ${uri}`);
        setTimeout(() => setHostToast(null), 3000);
        return true;
      },
      openEntityPicker: (opts) => setPickerState(opts),
      renderEntity: ({ uri, onRemove }) => {
        const known = PICKABLE_ECOSYSTEM_ENTITIES.find((e) => e.uri === uri);
        const isPlay = uri.includes('playbook');
        const isVideo = uri.includes('video');
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-sl-border bg-sl-surface-2 text-xs text-sl-heading">
            {isPlay ? (
              <BookOpen className="w-3.5 h-3.5 text-sl-accent" />
            ) : isVideo ? (
              <Film className="w-3.5 h-3.5 text-sl-accent" />
            ) : (
              <Paperclip className="w-3.5 h-3.5 text-sl-accent" />
            )}
            <button
              type="button"
              onClick={() => {
                setHostToast(`Verknüpftes Objekt geöffnet: ${known?.title ?? uri}`);
                setTimeout(() => setHostToast(null), 3000);
              }}
              className="hover:underline"
            >
              {known?.title ?? uri}
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                className="text-sl-muted hover:text-sl-heading ml-0.5"
                aria-label="Anhang entfernen"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </span>
        );
      },
    };
  }, [backendCtx, activeView, scopeType]);

  // Angehängte Runbooks für das simulierte Kalender-Termindetail über resolveEntities auflösen
  const activeAttachments = useMemo(
    () => eventAttachments[selectedEventId] ?? [],
    [eventAttachments, selectedEventId]
  );

  useEffect(() => {
    if (hostSurface !== 'calendar' || activeAttachments.length === 0) return;
    let cancelled = false;
    void backendPlugin
      .resolveEntities?.(
        {
          requests: activeAttachments.map((a) => ({
            uri: a.uri,
            entityType: a.entityType,
            id: a.id,
          })),
        },
        backendCtx
      )
      .then((list) => {
        if (cancelled || !list) return;
        const map: Record<string, ResolvedEntitySummary> = {};
        for (const item of list) map[item.uri] = item;
        setResolvedMap(map);
      });
    return () => {
      cancelled = true;
    };
  }, [hostSurface, activeAttachments, backendCtx]);

  // Pickable Runbooks laden, sobald der simulierte Runbook-Picker im Termin geöffnet wird
  useEffect(() => {
    if (!runbookPickerOpen) return;
    let cancelled = false;
    void backendPlugin
      .listPickableEntities?.({ query: '', limit: 30 }, backendCtx)
      .then((items) => {
        if (!cancelled) setPickableRunbooks(items ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [runbookPickerOpen, backendCtx]);

  // Home Preset laden, wenn Startseiten-Tab aktiv
  useEffect(() => {
    if (hostSurface !== 'home') return;
    void backendPlugin
      .resolveEntities?.(
        {
          requests: [
            {
              uri: 'sideline://runbook/preset/next-runbook',
              entityType: 'preset',
              id: 'next-runbook',
            },
          ],
        },
        backendCtx
      )
      .then((list) => setHomeResolved(list?.[0] ?? null));
  }, [hostSurface, backendCtx]);

  // Globale Suche (⌘K) gegen echtes `backendPlugin.searchEntities`
  useEffect(() => {
    if (!searchOpen) return;
    if (!searchTerm.trim()) {
      setSearchHits([]);
      return;
    }
    void backendPlugin.searchEntities?.(searchTerm, backendCtx).then((hits) => {
      setSearchHits([...(hits ?? [])]);
    });
  }, [searchOpen, searchTerm, backendCtx]);

  const HauptAnsicht = runbookPlugin.HauptAnsicht;
  const EntityEmbed = runbookPlugin.EntityEmbed;
  const activeCalEvent =
    DEMO_CALENDAR_EVENTS.find((e) => e.eventId === selectedEventId) ?? DEMO_CALENDAR_EVENTS[0];

  const handleAttachRunbookToEvent = (item: PickableEntityItem) => {
    setEventAttachments((prev) => {
      const curr = prev[selectedEventId] ?? [];
      if (curr.some((a) => a.uri === item.uri)) return prev;
      return {
        ...prev,
        [selectedEventId]: [
          ...curr,
          { uri: item.uri, entityType: item.entityType, id: item.id, mode: 'embed' },
        ],
      };
    });
    setRunbookPickerOpen(false);
  };

  const handleChangeEmbedMode = (uri: string, mode: EmbedMode) => {
    setEventAttachments((prev) => ({
      ...prev,
      [selectedEventId]: (prev[selectedEventId] ?? []).map((a) =>
        a.uri === uri ? { ...a, mode } : a
      ),
    }));
  };

  const handleDetachRunbookFromEvent = (uri: string) => {
    setEventAttachments((prev) => ({
      ...prev,
      [selectedEventId]: (prev[selectedEventId] ?? []).filter((a) => a.uri !== uri),
    }));
  };

  const pickerChoices = useMemo(() => {
    if (!pickerState) return [];
    if (pickerState.allowedTypes?.includes('event')) {
      return DEMO_CALENDAR_EVENTS.map((ev) => ({
        uri: ev.eventUri,
        kind: 'item' as const,
        pluginId: 'calendar',
        entityType: 'event',
        id: ev.eventId,
        title: ev.title,
        subtitle: `${ev.category} · ${ev.startTime} – ${ev.endTime} · ${ev.location}`,
      }));
    }
    return PICKABLE_ECOSYSTEM_ENTITIES;
  }, [pickerState]);

  return (
    <div className="min-h-screen bg-sl-canvas text-sl-text flex flex-col">
      {/* 3-Zonen Top-Bar */}
      <header className="sticky top-0 z-30 border-b border-sl-border bg-sl-surface/95 backdrop-blur-xs">
        <div className="max-w-[1440px] mx-auto px-6 h-14 flex items-center justify-between gap-8">
          <span className="font-display text-base font-semibold tracking-tight text-sl-heading whitespace-nowrap shrink-0">
            SidelineOS
          </span>

          <nav className="flex items-center gap-6 text-xs font-medium text-sl-muted">
            <button
              type="button"
              onClick={() => setHostSurface('app')}
              className={`inline-flex items-center gap-1.5 py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                hostSurface === 'app'
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent hover:text-sl-heading'
              }`}
            >
              Runbook-Ansicht
            </button>
            <button
              type="button"
              onClick={() => setHostSurface('calendar')}
              className={`inline-flex items-center gap-1.5 py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                hostSurface === 'calendar'
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent hover:text-sl-heading'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Termin-Embed &amp; Picker
            </button>
            <button
              type="button"
              onClick={() => setHostSurface('home')}
              className={`inline-flex items-center gap-1.5 py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                hostSurface === 'home'
                  ? 'border-sl-accent text-sl-heading'
                  : 'border-transparent hover:text-sl-heading'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Startseiten-Embed
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-1.5 py-1 whitespace-nowrap shrink-0 border-b-2 border-transparent hover:text-sl-heading"
            >
              <Search className="w-3.5 h-3.5" />
              Suche
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'Hell' : 'Dunkel'}
          </button>
        </div>

        {/* Kompakte SDK-v3.0-Kontext-Steuerung unterhalb des Headers */}
        <div className="border-t border-sl-border bg-sl-surface-2/60">
          <div className="max-w-[1440px] mx-auto px-6 py-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-sl-muted">
              <span>Scope</span>
              <select
                value={scopeType}
                onChange={(e) => setScopeType(e.target.value as 'space' | 'user')}
                className="px-2 py-1 rounded border border-sl-border bg-sl-surface text-sl-heading"
              >
                <option value="space">Space: Lions Herren I</option>
                <option value="user">Mein Bereich (/me)</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-sl-muted">
              <span>Perspektive / Rolle</span>
              <select
                value={personaId}
                onChange={(e) => setPersonaId(e.target.value)}
                className="px-2 py-1 rounded border border-sl-border bg-sl-surface text-sl-heading"
              >
                {PERSONAS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            {scopeType === 'space' && (
              <label className="inline-flex items-center gap-1.5 text-sl-muted">
                <span>Space-Status</span>
                <select
                  value={spaceStatus}
                  onChange={(e) => setSpaceStatus(e.target.value as SpaceStatus)}
                  className="px-2 py-1 rounded border border-sl-border bg-sl-surface text-sl-heading"
                >
                  <option value="ACTIVE">Aktiv</option>
                  <option value="ARCHIVED">Archiviert (409)</option>
                  <option value="LOCKED">Gesperrt (423)</option>
                </select>
              </label>
            )}

            <span className="text-sl-muted ml-auto hidden xl:inline">
              Aktive userTags:{' '}
              <span className="text-sl-heading font-medium">
                {persona.tags.length > 0 ? persona.tags.join(', ') : 'Keine'}
              </span>
            </span>
          </div>
        </div>
      </header>

      {hostToast && (
        <div className="max-w-[1440px] w-full mx-auto px-6 pt-3">
          <div className="px-4 py-2 rounded-lg border border-sl-border bg-sl-surface text-xs text-sl-heading">
            {hostToast}
          </div>
        </div>
      )}

      {/* Hauptfläche */}
      <main className="max-w-[1440px] w-full mx-auto px-6 py-6 flex-1">
        {hostSurface === 'app' && HauptAnsicht && <HauptAnsicht ctx={frontendCtx} />}

        {hostSurface === 'calendar' && EntityEmbed && (
          <div className="space-y-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-sl-heading">
                Termin-Einbindung über Universal Entity-Embed
              </h1>
              <p className="text-xs text-sl-muted">
                Runbooks erscheinen nicht mehr automatisch in jedem Termin, sondern werden wie
                Playbook-Spielzüge oder Videos gezielt per Entity-Picker angehängt.
              </p>
            </div>

            {/* Terminauswahl */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_CALENDAR_EVENTS.map((ev) => {
                const count = (eventAttachments[ev.eventId] ?? []).length;
                return (
                  <div
                    key={ev.eventId}
                    onClick={() => setSelectedEventId(ev.eventId)}
                    className={`p-4 rounded-lg border cursor-pointer transition-colors space-y-1.5 ${
                      selectedEventId === ev.eventId
                        ? 'border-sl-accent bg-sl-surface'
                        : 'border-sl-border bg-sl-surface hover:border-sl-heading'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-sl-muted">
                      <span>{ev.category}</span>
                      <span className="font-mono tabular-nums">
                        {ev.startTime} – {ev.endTime}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-sl-heading">{ev.title}</div>
                    <div className="text-xs text-sl-muted flex items-center justify-between">
                      <span>{ev.location}</span>
                      <span className="font-mono">{count} angehängt</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Simuliertes Termindetail mit expliziten Entity-Anhängen */}
            <div className="rounded-xl border border-sl-border bg-sl-surface overflow-hidden">
              <div className="p-5 border-b border-sl-border flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-sl-muted">
                    Kalender-Termindetail · {activeCalEvent.category} ·{' '}
                    <span className="font-mono tabular-nums">
                      {activeCalEvent.startTime} – {activeCalEvent.endTime}
                    </span>
                  </div>
                  <h2 className="font-display text-xl font-semibold text-sl-heading mt-0.5">
                    {activeCalEvent.title}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRunbookPickerOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sl-accent text-white hover:opacity-90"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Runbook anhängen
                  </button>
                  <button
                    type="button"
                    onClick={() => frontendCtx.navigateToView('new')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sl-border bg-sl-surface-2 text-sl-heading hover:bg-sl-canvas"
                  >
                    Neu anlegen (quickCreate)
                  </button>
                </div>
              </div>

              <div className="p-5 bg-sl-canvas/50 space-y-4">
                {activeAttachments.length === 0 ? (
                  <div className="p-8 rounded-lg border border-dashed border-sl-border text-center space-y-2">
                    <p className="text-sm font-medium text-sl-heading">
                      Kein Runbook an diesen Termin angehängt
                    </p>
                    <p className="text-xs text-sl-muted">
                      Klicke auf „Runbook anhängen“, um ein bestehendes Ablauf-Runbook als Chip,
                      Karte oder kompaktes Embed einzubinden.
                    </p>
                  </div>
                ) : (
                  activeAttachments.map((att) => (
                    <div key={att.uri} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-sl-muted font-mono">{att.uri}</span>
                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-sl-surface-2 border border-sl-border">
                            {(['chip', 'card', 'embed'] as const).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => handleChangeEmbedMode(att.uri, m)}
                                className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                                  att.mode === m
                                    ? 'bg-sl-surface text-sl-heading'
                                    : 'text-sl-muted hover:text-sl-heading'
                                }`}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDetachRunbookFromEvent(att.uri)}
                            className="p-1 text-sl-muted hover:text-red-600"
                            aria-label="Anhang entfernen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <EntityEmbed
                        key={`${att.uri}-${att.mode}-${personaId}-${scopeType}`}
                        ctx={frontendCtx}
                        uri={att.uri}
                        entityType={att.entityType}
                        entityId={att.id}
                        kind="item"
                        mode={att.mode}
                        resolved={resolvedMap[att.uri]}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {hostSurface === 'home' && EntityEmbed && (
          <div className="space-y-6 max-w-2xl">
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-sl-heading">
                Startseiten-Preset &amp; Entity-Embed
              </h1>
              <p className="text-xs text-sl-muted">
                Live-Auflösung von <span className="font-mono">sideline://runbook/preset/next-runbook</span>{' '}
                über <span className="font-mono">backendPlugin.resolveEntities</span>.
              </p>
            </div>
            {homeResolved && (
              <EntityEmbed
                ctx={frontendCtx}
                uri={homeResolved.uri}
                entityType={homeResolved.entityType}
                entityId={homeResolved.id}
                kind={homeResolved.kind}
                mode="embed"
                resolved={homeResolved}
              />
            )}
          </div>
        )}
      </main>

      {/* Simulierter Runbook-Entity-Picker für Termin-Anhänge */}
      {runbookPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-sl-border">
              <h3 className="text-sm font-semibold text-sl-heading">
                Runbook an Termin anhängen (listPickableEntities)
              </h3>
              <button
                type="button"
                onClick={() => setRunbookPickerOpen(false)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 space-y-1.5 max-h-80 overflow-y-auto">
              {pickableRunbooks.length === 0 ? (
                <p className="text-xs text-sl-muted p-3">Keine auswählbaren Runbooks gefunden.</p>
              ) : (
                pickableRunbooks.map((item) => (
                  <button
                    key={item.uri}
                    type="button"
                    onClick={() => handleAttachRunbookToEvent(item)}
                    className="w-full text-left p-3 rounded-lg border border-sl-border bg-sl-canvas hover:border-sl-accent transition-colors"
                  >
                    <div className="text-xs font-semibold text-sl-heading">{item.title}</div>
                    {item.subtitle && (
                      <div className="text-[11px] text-sl-muted mt-0.5">{item.subtitle}</div>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Simulierter Core-Entity-Picker (Playbook, Video, Drills oder Kalender-Termine) */}
      {pickerState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-sl-border">
              <h3 className="text-sm font-semibold text-sl-heading">
                {pickerState.title ?? 'Inhalt aus SidelineOS anhängen'}
              </h3>
              <button
                type="button"
                onClick={() => setPickerState(null)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 space-y-1.5">
              {pickerChoices.map((item) => (
                <button
                  key={item.uri}
                  type="button"
                  onClick={() => {
                    void pickerState.onSelect({
                      ...item,
                      displayMode: pickerState.defaultDisplayMode ?? 'chip',
                    });
                    setPickerState(null);
                  }}
                  className="w-full text-left p-3 rounded-lg border border-sl-border bg-sl-canvas hover:border-sl-accent transition-colors"
                >
                  <div className="text-xs font-semibold text-sl-heading">{item.title}</div>
                  <div className="text-[11px] text-sl-muted mt-0.5">{item.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Globale Core-Suche Modal (⌘K) */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 p-4">
          <div className="w-full max-w-lg rounded-xl border border-sl-border bg-sl-surface shadow-xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-sl-border">
              <Search className="w-4 h-4 text-sl-muted" />
              <input
                autoFocus
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Runbooks durchsuchen (searchEntities) …"
                className="flex-1 bg-transparent text-sm text-sl-heading focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="p-1 text-sl-muted hover:text-sl-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 max-h-80 overflow-y-auto space-y-1">
              {searchTerm.trim() === '' ? (
                <p className="text-xs text-sl-muted p-3">
                  Suchbegriff eingeben, z. B. „Redzone“, „Spieltag“ oder „Training“.
                </p>
              ) : searchHits.length === 0 ? (
                <p className="text-xs text-sl-muted p-3">Keine Treffer gefunden.</p>
              ) : (
                searchHits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      frontendCtx.navigateToUri?.(hit.uri);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-sl-surface-2 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-sl-heading truncate">
                        {hit.title}
                      </div>
                      <div className="text-[11px] text-sl-muted">{hit.subtitle}</div>
                    </div>
                    <span className="text-[11px] text-sl-muted shrink-0">{hit.badge}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
