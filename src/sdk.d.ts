/**
 * Lokaler Typ-Vertrag für `@sidelineos/plugin-sdk` v3.0 (abgeglichen mit SidelineOS-core v0.3.0).
 * Das SDK wird im Browser über die Core-ImportMap (`/api/v3/plugins/runtime/_shared/sdk.js`)
 * bereitgestellt; im Server-Bundle (`dist/server.js`) wird ausschließlich `import type` verwendet.
 */
declare module '@sidelineos/plugin-sdk' {
  import type { ComponentType, ReactNode } from 'react';

  export type UnterstuetzteSprache = 'de' | 'en';
  export type PluginId = string;

  export const SIDELINE_SDK_VERSION: '3.0';
  export type PluginSdkVersion = typeof SIDELINE_SDK_VERSION;

  export const MAX_SPACE_DEPTH: 3;
  export type SpaceDepth = 0 | 1 | 2 | 3;
  export type SpaceKind =
    | 'club'
    | 'department'
    | 'team'
    | 'unit'
    | 'event'
    | 'group'
    | 'project';
  export type SpaceRolle = 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST';
  export type MitgliedschaftStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  export type SpaceStatus = 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
  export type SpaceVisibility = 'private' | 'org' | 'public';
  export type SpaceJoinPolicy = 'invite_only' | 'approval' | 'open';
  export type SpaceMemberListVisibility = 'members' | 'admins_only';
  export type SpaceStorageMode = 'own' | 'inherit_parent';
  export type ScopeTyp = 'user' | 'space';
  export type NotificationPrioritaet = 'info' | 'warning' | 'urgent';

  export interface ActiveScope {
    type: ScopeTyp;
    id: string;
    spaceId?: string;
  }

  export type PrincipalRef =
    | `user:${string}`
    | `space:${string}`
    | `space-role:${string}:${SpaceRolle}`;

  export type GrantPermission = 'read' | 'comment' | 'write';

  export interface ResourceGrantRecord {
    id: string;
    pluginId: PluginId;
    resourceType: string;
    resourceId: string;
    ownerPrincipal: PrincipalRef;
    granteePrincipal: PrincipalRef;
    permission: GrantPermission;
    grantedBy: string | null;
    expiresAt: string | null;
    createdAt: string;
  }

  export interface AnalyticsRollupPunkt {
    bucketDate: string;
    scopeKey: string;
    pluginId: string;
    metricKey: string;
    eventCount: number;
    uniqueActors: number | null;
    suppressed: boolean;
  }

  export type BenutzerAccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  export type ProfilSichtbarkeit = 'private' | 'authenticated' | 'public';

  export interface SpeicherStatus {
    nodeId: string;
    istByoNode?: boolean;
    geerbterPoolSpaceId?: string | null;
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  }

  export type BenutzerSpeicherStatus = SpeicherStatus;
  export type SpaceSpeicherStatus = SpeicherStatus;

  export interface BenutzerKonto {
    uuid: string;
    benutzername: string;
    vollerName: string;
    email: string;
    istSysadmin: boolean;
    accountStatus?: BenutzerAccountStatus;
    profileVisibility?: ProfilSichtbarkeit;
    speicher?: BenutzerSpeicherStatus;
    preferredLocale: UnterstuetzteSprache;
    preferredTheme?: string;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface SpaceLockInfo {
    ownerNode: string;
    expiresAt: string | null;
  }

  export interface SpaceKontext {
    id: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: SpaceDepth;
    slug: string;
    name: string;
    kind: SpaceKind;
    description: string;
    accentColor: string;
    visibility: SpaceVisibility;
    joinPolicy: SpaceJoinPolicy;
    memberListVisibility: SpaceMemberListVisibility;
    status: SpaceStatus;
    lockOwnerNode?: string | null;
    lockExpiresAt?: string | null;
    inheritParentAdmins: boolean;
    storageMode: SpaceStorageMode;
    speicher: SpaceSpeicherStatus;
    legacyClubId?: string | null;
    legacyTeamId?: string | null;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    createdBy?: string | null;
    createdAt: string;
  }

  export interface SpaceBreadcrumbEintrag {
    id: string;
    name: string;
    slug: string;
    kind: SpaceKind;
    depth: SpaceDepth;
  }

  export interface MemberSpaceSummary {
    spaceId: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: SpaceDepth;
    slug: string;
    name: string;
    kind: SpaceKind;
    accentColor: string;
    status: SpaceStatus;
    effectiveRole: SpaceRolle;
    inheritedFromAncestor: boolean;
    tags: string[];
  }

  export interface SpaceMitgliedschaft {
    id: string;
    userUuid: string;
    spaceId: string;
    rolle: SpaceRolle;
    tags: string[];
    status: MitgliedschaftStatus;
    beigetretenAm: string;
  }

  export interface EinladungEintrag {
    id: string;
    spaceId: string;
    rolle: SpaceRolle;
    tags: string[];
    alsoJoinRoot: boolean;
    zielEmail?: string;
    bestaetigungErforderlich: boolean;
    gueltigBis: string;
    aktiv: boolean;
    erstelltAm: string;
  }

  export interface SidelineUriRef {
    raw: string;
    originInstance?: string;
    pluginSlug: PluginId;
    entityType: string;
    id: string;
  }

  export type SidelineUriAufloesung =
    | {
        ok: true;
        uri: SidelineUriRef;
        pluginId: PluginId;
        routeSegment: string;
        href: string;
      }
    | {
        ok: false;
        fehler: string;
        grund: 'INVALID_URI' | 'PLUGIN_NOT_INSTALLED' | 'PLUGIN_DISABLED' | 'ENTITY_UNSUPPORTED';
        pluginId?: PluginId;
      };

  export type SidelineCssToken = `--sl-${string}`;

  export interface PluginThemePreset {
    id: string;
    name: string;
    beschreibung?: string;
    colorScheme: 'dark' | 'light';
    tokens: Partial<Record<SidelineCssToken, string>>;
    overrideSpaceAccent?: boolean;
  }

  export type PluginIconName =
    | 'film'
    | 'book-open'
    | 'clipboard-check'
    | 'layers'
    | 'puzzle'
    | 'users'
    | 'hard-drive'
    | 'mail'
    | 'store'
    | 'git-branch'
    | 'shield'
    | 'calendar'
    | 'bar-chart-3'
    | 'activity'
    | 'share-2'
    | 'clock'
    | 'file-text'
    | 'globe'
    | 'building-2'
    | 'folder-tree'
    | 'sparkles';

  export type PluginCatalogCategory =
    | 'core'
    | 'dev'
    | 'tactics'
    | 'creation'
    | 'organisation'
    | 'community'
    | 'data';

  export const ERLAUBTE_CATALOG_CATEGORIES: readonly PluginCatalogCategory[];

  export type PluginNavigationSection =
    | 'overview'
    | 'organisation'
    | 'tactics'
    | 'creation'
    | 'members'
    | 'community'
    | 'tools';

  export const ERLAUBTE_NAVIGATION_SECTIONS: readonly PluginNavigationSection[];

  export type StandardPluginPermission =
    | 'db:plugin-schema'
    | 'storage:user-rw'
    | 'storage:space-rw'
    | 'notifications:send'
    | 'notifications:channel'
    | 'share:public-links'
    | 'grants:manage'
    | 'metrics:emit'
    | 'theme:presets'
    | 'ui:home-widget'
    | 'ui:profile-tab'
    | 'ui:entity-slot'
    | 'ui:entity-embed'
    | 'entities:data-export'
    | 'ui:account-panel'
    | 'ui:space-panel'
    | 'ui:system-panel';

  export type PrivilegiertePluginPermission =
    | 'storage:provider'
    | 'storage:driver'
    | 'core:org-manage'
    | 'core:users-manage'
    | 'core:plugins-manage'
    | 'core:storage-quota-manage'
    | 'core:storage-nodes-manage'
    | 'core:analytics-read'
    | 'core:space-lock'
    | 'public:routes'
    | 'dev:git-install';

  export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

  export const PRIVILEGIERTE_CAPABILITIES: readonly PrivilegiertePluginPermission[];
  export const PRIVILEGIERTE_CAPABILITY_BESCHREIBUNGEN: Record<
    PrivilegiertePluginPermission,
    { de: string; en: string }
  >;
  export function istPrivilegierteCapability(
    permission: PluginPermission
  ): permission is PrivilegiertePluginPermission;

  export type PluginSurfaceTyp = 'app' | 'headless' | 'system';
  export type PluginScopeEbene = 'user' | 'space' | 'global';
  export type SettingsPanelZiel = 'account' | 'space' | 'system';
  export type PluginNavigationLayout = 'standard' | 'wide';

  export interface PluginSidebarItem {
    id: string;
    label: string;
    routeSegment: string;
    requiredRoles?: SpaceRolle[];
    badgeKey?: string;
  }

  export interface PluginSidebarGroup {
    id: string;
    label: string;
    items: PluginSidebarItem[];
  }

  export interface PluginSettingsPanelDef {
    id: string;
    target: SettingsPanelZiel;
    group: string;
    label: string;
    labelEn?: string;
    routeSegment: string;
    requiredRoles?: SpaceRolle[];
  }

  export interface PluginHomeWidgetDef {
    id: string;
    title: string;
    description?: string;
    scopes: ScopeTyp[];
    size?: 'sm' | 'md' | 'lg';
    order?: number;
    routeSegment?: string;
  }

  export interface PluginProfileTabDef {
    id: string;
    label: string;
    routeSegment: string;
    order?: number;
    requiresPublicProfile?: boolean;
  }

  export type PluginEntitySlotRegion = 'badge' | 'header-action' | 'sidebar' | 'panel' | 'tab';

  export interface PluginEntitySlotDef {
    id: string;
    targetEntityType: string;
    label: string;
    labelEn?: string;
    order?: number;
    placement?: 'tab' | 'card';
    region?: PluginEntitySlotRegion;
  }

  export type EntityDisplayMode = 'chip' | 'card' | 'embed' | 'stage';
  export type EntityKind = 'item' | 'preset';
  export type EntityLinkRelation = 'attachment' | 'pin' | 'embed' | 'reference';
  export type EntityPresetSubjectMode = 'viewer' | 'space' | 'pin_creator' | 'member';

  export interface EntityQuickCreateDef {
    label: string;
    labelEn?: string;
    routeSegment: string;
  }

  export interface PluginEntityDef {
    type: string;
    presetId?: string;
    kind?: EntityKind;
    label: string;
    labelEn?: string;
    pluralLabel?: string;
    pluralLabelEn?: string;
    description?: string;
    icon?: PluginIconName;
    modes?: EntityDisplayMode[];
    scopes?: ScopeTyp[];
    pickerEnabled?: boolean;
    pinnableToHome?: boolean;
    defaultPinned?: boolean;
    defaultSpan?: 'half' | 'full';
    allowedSubjectModes?: EntityPresetSubjectMode[];
    defaultSubjectMode?: EntityPresetSubjectMode;
    quickCreate?: EntityQuickCreateDef;
    supportsLiveSync?: boolean;
    dataSchemas?: string[];
  }

  export interface EntityLinkConfig {
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
    subjectUserLabel?: string | null;
    span?: 'half' | 'full';
    titleOverride?: string | null;
    [key: string]: unknown;
  }

  export interface EntityLinkRecord {
    id: string;
    scopeType: ScopeTyp;
    scopeId: string;
    sourceUri: string;
    targetUri: string;
    relation: EntityLinkRelation;
    displayMode: EntityDisplayMode;
    sortOrder: number;
    config: EntityLinkConfig;
    originInstance?: string | null;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
  }

  export interface ResolvedEntitySummary {
    uri: string;
    pluginId: PluginId;
    entityType: string;
    id: string;
    kind: EntityKind;
    accessible: boolean;
    title: string;
    subtitle?: string;
    badge?: string;
    icon?: PluginIconName;
    accentColor?: string;
    thumbnailUrl?: string;
    summaryFields?: Array<{ label: string; value: string }>;
    routeSegment?: string;
    supportedModes?: EntityDisplayMode[];
    updatedAt?: string;
    unavailableReason?: 'NOT_FOUND' | 'FORBIDDEN' | 'PLUGIN_DISABLED' | 'TIMEOUT';
  }

  export interface PickableEntityItem {
    uri: string;
    pluginId: PluginId;
    entityType: string;
    id: string;
    kind: EntityKind;
    title: string;
    subtitle?: string;
    badge?: string;
    icon?: PluginIconName;
    thumbnailUrl?: string;
    updatedAt?: string;
    spaceId?: string | null;
  }

  export interface EntityLiveSessionBridge<TState = Record<string, unknown>> {
    sessionId: string;
    role: 'presenter' | 'spectator';
    state: TState;
    onStateChange?: (patch: Partial<TState>) => void;
  }

  export interface PluginEntityRouteDef {
    entityType: string;
    routeTemplate: string;
  }

  export interface PluginPublicRouteDef {
    pathPrefix: string;
    label?: string;
    allowUnauthenticatedApi?: boolean;
  }

  export interface PluginGuestRouteDef {
    enabled: boolean;
    label?: string;
  }

  export interface PluginNavigationManifest {
    surface: PluginSurfaceTyp;
    scopes: PluginScopeEbene[];
    section?: PluginNavigationSection;
    order?: number;
    sidebarGroups?: PluginSidebarGroup[];
    settingsPanels?: PluginSettingsPanelDef[];
    defaultSidebarCollapsed?: boolean;
    layout?: PluginNavigationLayout;
  }

  export interface PluginManifest {
    id: PluginId;
    name: string;
    kurzbeschreibung: string;
    version: string;
    sdkVersion: PluginSdkVersion;
    minCoreVersion: string;
    catalogCategory: PluginCatalogCategory;
    icon: PluginIconName;
    permissions: PluginPermission[];
    navigation: PluginNavigationManifest;
    storagePrefix?: string;
    repositoryUrl?: string;
    author?: string;
    themes?: PluginThemePreset[];
    widgets?: PluginHomeWidgetDef[];
    profileTabs?: PluginProfileTabDef[];
    entitySlots?: PluginEntitySlotDef[];
    entities?: PluginEntityDef[];
    entityRoutes?: PluginEntityRouteDef[];
    publicRoutes?: PluginPublicRouteDef[];
    guestRoute?: PluginGuestRouteDef;
  }

  // --- Storage-Ökosystem (Multi-Pool & 2-Ebenen-Migration) ---
  export interface StorageMultipartPartRef {
    partNumber: number;
    etag: string;
  }

  export interface StoragePresignUploadParams {
    objectPath: string;
    contentType?: string;
    fileSizeBytes?: number;
    sizeBytes?: number;
    targetNodeId?: string;
    entityUri?: string;
    expiresInSeconds?: number;
  }

  export interface StoragePresignDownloadParams {
    objectPath: string;
    expiresInSeconds?: number;
  }

  export type StoragePoolType = 'system' | 'byo' | 'inherited';
  export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';
  export type StorageNodeOwnerScope = 'system' | `space:${string}` | `user:${string}`;

  export interface ScopePoolSummary {
    nodeId: string;
    qualifiedNodeId: string;
    driverId: string | null;
    label: string;
    poolType: StoragePoolType;
    ownerScope: StorageNodeOwnerScope;
    status: StorageDriverNodeStatus;
    isDefault: boolean;
    isByo: boolean;
    inheritedFromSpaceId?: string | null;
  }

  export interface ObjectLocation {
    objectKey: string;
    nodeId: string;
    driverId?: string | null;
    poolType: StoragePoolType;
    ownerScope: StorageNodeOwnerScope;
    pluginId?: string | null;
    entityUri?: string | null;
    sizeBytes?: number | null;
    contentType?: string | null;
    etag?: string | null;
    updatedAt?: string;
  }

  export interface MigrateScopeObjectsParams {
    objectKeys?: string[];
    entityUri?: string;
    prefix?: string;
    targetNodeId: string;
    cleanupDelayMinutes?: number;
  }

  export interface MigrateScopeObjectsResult {
    jobId?: string;
    targetNodeId: string;
    migratedCount: number;
    skippedCount: number;
    failedCount: number;
    bytesMoved: number;
    cleanupScheduledAt?: string | null;
    errors?: Array<{ objectKey: string; message: string }>;
  }

  export interface CopyScopeObjectsItem {
    sourceKey: string;
    targetKey: string;
    entityUri?: string;
  }

  export interface CopyScopeObjectsParams {
    targetOwnerScope: `space:${string}` | `user:${string}`;
    targetNodeId?: string;
    items: CopyScopeObjectsItem[];
  }

  export interface CopyScopeObjectsResult {
    targetOwnerScope: `space:${string}` | `user:${string}`;
    targetNodeId: string;
    copiedCount: number;
    failedCount: number;
    bytesCopied: number;
    quotaAlreadyUpdated?: boolean;
    items: Array<{
      sourceKey: string;
      targetKey: string;
      sizeBytes: number;
      etag?: string;
      nodeId: string;
    }>;
    errors?: Array<{ sourceKey: string; targetKey: string; message: string }>;
  }

  export interface PluginStorageScope {
    readonly prefix: string;
    getSignedUploadUrl(
      params: StoragePresignUploadParams
    ): Promise<{ url: string; key: string; objectPath: string; expiresIn: number; nodeId: string }>;
    getSignedDownloadUrl(
      params: StoragePresignDownloadParams
    ): Promise<{ url: string; key: string; expiresIn: number }>;
    initiateMultipartUpload(params: {
      objectPath: string;
      contentType?: string;
      fileSizeBytes?: number;
      sizeBytes?: number;
      targetNodeId?: string;
      entityUri?: string;
    }): Promise<{ uploadId: string; key: string; maxFileSizeBytes: number; nodeId: string }>;
    getSignedMultipartPartUrl(params: {
      objectPath: string;
      uploadId: string;
      partNumber: number;
      expiresInSeconds?: number;
      targetNodeId?: string;
    }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
    completeMultipartUpload(params: {
      objectPath: string;
      uploadId: string;
      parts: StorageMultipartPartRef[];
      targetNodeId?: string;
    }): Promise<{ key: string; etag?: string; location?: string }>;
    abortMultipartUpload(params: {
      objectPath: string;
      uploadId: string;
      targetNodeId?: string;
    }): Promise<void>;
    deleteObject(objectPath: string, estimatedBytes?: number): Promise<void>;
    listAvailablePools(): Promise<ScopePoolSummary[]>;
    getObjectLocations(params?: {
      objectKeys?: string[];
      entityUri?: string;
      prefix?: string;
    }): Promise<ObjectLocation[]>;
    migrateObjects(params: MigrateScopeObjectsParams): Promise<MigrateScopeObjectsResult>;
    copyObjectsToScope(params: CopyScopeObjectsParams): Promise<CopyScopeObjectsResult>;
  }

  export interface StorageProviderAdapter {
    readonly providerId: string;
    readonly label: string;
    presignUpload(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      expiresInSeconds: number;
      ownerScope?: StorageNodeOwnerScope;
      pluginId?: string;
      entityUri?: string;
      sizeBytes?: number;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    presignDownload(params: {
      nodeId: string;
      key: string;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    initiateMultipartUpload(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      ownerScope?: StorageNodeOwnerScope;
      pluginId?: string;
      entityUri?: string;
      sizeBytes?: number;
    }): Promise<{ uploadId: string; key: string }>;
    presignMultipartPart(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      partNumber: number;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
    completeMultipartUpload(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      parts: StorageMultipartPartRef[];
    }): Promise<{ key: string; etag?: string; location?: string }>;
    abortMultipartUpload(params: { nodeId: string; key: string; uploadId: string }): Promise<void>;
    deleteObject(params: { nodeId: string; key: string }): Promise<void>;
    healthCheck?(nodeId?: string): Promise<{ ok: boolean; nachricht: string }>;
  }

  export interface StorageDriverCapabilities {
    directPresignedUrls: boolean;
    multipartUpload: boolean;
  }

  export interface StorageDriverConfigField {
    key: string;
    label: string;
    labelEn?: string;
    type: 'text' | 'url' | 'password' | 'boolean' | 'select';
    required: boolean;
    placeholder?: string;
    secret?: boolean;
    options?: Array<{ value: string; label: string }>;
  }

  export interface StorageDriverNodeDescriptor {
    driverId: string;
    nodeId: string;
    qualifiedNodeId: string;
    label: string;
    status: StorageDriverNodeStatus;
    isDefault: boolean;
    ownerScope?: StorageNodeOwnerScope;
    endpoint?: string;
    region?: string;
    bucket?: string;
  }

  export interface StorageDriverAdapter {
    readonly driverId: string;
    readonly label: string;
    readonly capabilities: StorageDriverCapabilities;
    readonly supportsSelfService?: boolean;
    readonly configSchema?: readonly StorageDriverConfigField[];
    listNodes(): Promise<StorageDriverNodeDescriptor[]>;
    healthCheck(nodeId?: string): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
  }

  export function parseQualifiedNodeId(rawNodeId: string): {
    driverId: string | null;
    nodeId: string;
  };

  // --- Notifications, Grants, Metrics, Search ---
  export interface NotificationEmpfaengerInfo {
    uuid: string;
    vollerName: string;
    benutzername: string;
    email: string;
    preferredLocale: UnterstuetzteSprache;
  }

  export interface NotificationPayload {
    eventType: string;
    title: string;
    message: string;
    linkPath?: string;
    priority?: NotificationPrioritaet;
    recipientUserUuids?: string[];
    channels?: string[];
    metadata?: Record<string, unknown>;
  }

  export interface NotificationDispatchEvent {
    eventType: string;
    title: string;
    message: string;
    linkPath?: string;
    priority: NotificationPrioritaet;
    sourcePluginId: string;
    spaceId?: string;
    recipients: NotificationEmpfaengerInfo[];
    metadata: Record<string, unknown>;
    createdAt: string;
  }

  export interface NotificationChannelErgebnis {
    channelId: string;
    providerPluginId: string;
    status: 'sent' | 'skipped' | 'failed';
    delivered: number;
    error?: string;
  }

  export interface NotificationDispatchErgebnis {
    notificationIds: string[];
    recipientCount: number;
    channelResults: NotificationChannelErgebnis[];
  }

  export interface PluginNotificationChannelDef {
    id: string;
    label: string;
    description?: string;
    explicitOnly?: boolean;
  }

  export interface PluginNotificationChannelInfo {
    id: string;
    label: string;
    description?: string;
    providerPluginId: string;
    aktiv: boolean;
  }

  export interface PluginNotificationScope {
    send(payload: NotificationPayload): Promise<NotificationDispatchErgebnis>;
    listChannels(): Promise<PluginNotificationChannelInfo[]>;
  }

  export interface PluginGrantsScope {
    grant(input: {
      resourceType: string;
      resourceId: string;
      grantee: PrincipalRef;
      permission?: GrantPermission;
      expiresAt?: string | null;
    }): Promise<ResourceGrantRecord>;
    revoke(input: {
      resourceType: string;
      resourceId: string;
      grantee: PrincipalRef;
    }): Promise<boolean>;
    listForResource(resourceType: string, resourceId: string): Promise<ResourceGrantRecord[]>;
    listAccessibleForCurrentUser(resourceType?: string): Promise<ResourceGrantRecord[]>;
    canCurrentUserAccess(
      resourceType: string,
      resourceId: string,
      minPermission?: GrantPermission
    ): Promise<boolean>;
  }

  export interface PluginMetricsScope {
    increment(metricKey: string, amount?: number): Promise<void>;
  }

  export interface PluginSearchResultItem {
    id: string;
    entityType: string;
    title: string;
    subtitle?: string;
    uri: string;
    spaceId?: string | null;
    badge?: string;
  }

  export interface PluginSelfServiceStorageScope {
    readonly ownerScope: `user:${string}` | `space:${string}`;
    getOwnStorageStatus(): Promise<SpeicherStatus | null>;
    assignOwnNode(nodeId: string): Promise<SpeicherStatus | null>;
  }

  export interface PluginCoreAnalyticsScope {
    queryRollups(params: {
      scopeKey?: string;
      pluginId?: string;
      fromDate: string;
      toDate: string;
    }): Promise<AnalyticsRollupPunkt[]>;
    isEnabled(): Promise<boolean>;
  }

  export interface PluginCoreSpaceLockScope {
    lockSpace(
      spaceId: string,
      params: { ownerNode: string; expiresAt?: string | null }
    ): Promise<SpaceKontext | null>;
    unlockSpace(spaceId: string, ownerNode?: string): Promise<SpaceKontext | null>;
  }

  export interface PluginCoreAdminScope {
    org?: Record<string, unknown>;
    users?: Record<string, unknown>;
    plugins?: Record<string, unknown>;
    storageQuota?: Record<string, unknown>;
    storageNodes?: Record<string, unknown>;
    storageDrivers?: Record<string, unknown>;
    analytics?: PluginCoreAnalyticsScope;
    spaceLock?: PluginCoreSpaceLockScope;
  }

  // --- Frontend-Kontext & Komponenten-Hooks ---
  export interface RenderEntitySlotsOptions {
    entityType: string;
    entityUri: string;
    entityId?: string;
    entityTitle?: string;
    spaceId?: string | null;
    entityMeta?: Record<string, unknown>;
    placement?: 'tab' | 'card' | 'all';
    region?: PluginEntitySlotRegion | 'all';
  }

  export interface EntityPickerSelection {
    uri: string;
    kind: EntityKind;
    pluginId: PluginId;
    entityType: string;
    id: string;
    title: string;
    displayMode: EntityDisplayMode;
    config?: EntityLinkConfig;
  }

  export interface OpenEntityPickerOptions {
    allowedKinds?: EntityKind[];
    allowedTypes?: string[];
    requiredDataSchema?: string;
    defaultDisplayMode?: EntityDisplayMode;
    spaceId?: string | null;
    title?: string;
    onSelect: (selection: EntityPickerSelection) => void | Promise<void>;
  }

  export interface RenderEntityOptions {
    uri: string;
    mode?: EntityDisplayMode;
    config?: EntityLinkConfig;
    spaceId?: string | null;
    liveSession?: EntityLiveSessionBridge;
    onRemove?: () => void;
  }

  export interface RenderEntityAttachmentsOptions {
    sourceUri: string;
    relation?: EntityLinkRelation;
    defaultDisplayMode?: EntityDisplayMode;
    allowedKinds?: EntityKind[];
    allowedTypes?: string[];
    spaceId?: string | null;
    editable?: boolean;
    title?: string;
    addButtonLabel?: string;
    emptyText?: string;
  }

  export interface PluginLaufzeitKontext {
    pluginId: PluginId;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    isReadOnly: boolean;
    lockInfo: SpaceLockInfo | null;
    user: BenutzerKonto;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    activeView: string;
    navigateToView: (routeSegment: string) => void;
    navigateToUri?: (sidelineUri: string) => boolean;
    renderEntitySlots?: (options: RenderEntitySlotsOptions) => ReactNode;
    openEntityPicker?: (options: OpenEntityPickerOptions) => void;
    renderEntity?: (options: RenderEntityOptions) => ReactNode;
    renderEntityAttachments?: (options: RenderEntityAttachmentsOptions) => ReactNode;
    locale: UnterstuetzteSprache;
    apiBaseUrl: string;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginAnsichtProps {
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginHomeWidgetProps {
    widgetId: string;
    ctx: PluginLaufzeitKontext;
    openPlugin: (routeSegment?: string) => void;
  }

  export interface PluginEntitySlotProps {
    slotId: string;
    entityType: string;
    entityUri: string;
    entityId?: string;
    entityTitle?: string;
    spaceId?: string | null;
    entityMeta?: Record<string, unknown>;
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginEntityEmbedProps {
    uri: string;
    entityType: string;
    entityId: string;
    kind: EntityKind;
    mode: EntityDisplayMode;
    config?: EntityLinkConfig;
    resolved?: ResolvedEntitySummary | null;
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
    liveSession?: EntityLiveSessionBridge;
    ctx: PluginLaufzeitKontext;
    onOpenFull?: () => void;
  }

  export interface PluginProfileTabProps {
    tabId: string;
    targetUser: {
      uuid: string;
      benutzername: string;
      vollerName: string;
      profileVisibility: ProfilSichtbarkeit;
      metadata: Record<string, unknown>;
    };
    viewer: BenutzerKonto | null;
    locale: UnterstuetzteSprache;
    publicApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginPublicRouteProps {
    pluginId: PluginId;
    path: string;
    locale: UnterstuetzteSprache;
    viewer: BenutzerKonto | null;
    publicApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
    navigate: (path: string) => void;
    registeredProfileTabs: Array<{
      pluginId: PluginId;
      tab: PluginProfileTabDef;
      component?: ComponentType<PluginProfileTabProps>;
    }>;
  }

  export interface PluginGuestViewProps {
    pluginId: PluginId;
    token: string;
    subPath: string;
    locale: UnterstuetzteSprache;
    guestApiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginSettingsPanelProps {
    panelId: string;
    target: SettingsPanelZiel;
    space: SpaceKontext | null;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
    onContextRefresh: () => Promise<void>;
  }

  export interface SidelinePlugin {
    manifest: PluginManifest;
    HauptAnsicht?: ComponentType<PluginAnsichtProps>;
    OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
    HomeWidget?: ComponentType<PluginHomeWidgetProps>;
    ProfileTab?: ComponentType<PluginProfileTabProps>;
    EntitySlot?: ComponentType<PluginEntitySlotProps>;
    EntityEmbed?: ComponentType<PluginEntityEmbedProps>;
    OeffentlicheRouteAnsicht?: ComponentType<PluginPublicRouteProps>;
    GuestAnsicht?: ComponentType<PluginGuestViewProps>;
    SettingsPanel?: ComponentType<PluginSettingsPanelProps>;
  }

  // --- Backend-Kontext & Hooks ---
  export interface PluginSqlMigration {
    name: string;
    sql: string;
  }

  export interface PluginDbScope {
    readonly schemaName: string;
    query<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number }>;
  }

  export interface PluginBackendAnfrage {
    method: string;
    path: string;
    scope: 'user' | 'space' | 'system';
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
  }

  export interface PluginBackendAntwort {
    status: number;
    body: unknown;
  }

  export interface PluginBackendKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    storage?: PluginStorageScope;
    selfServiceStorage?: PluginSelfServiceStorageScope;
    notifications?: PluginNotificationScope;
    grants?: PluginGrantsScope;
    metrics?: PluginMetricsScope;
    coreAdmin?: PluginCoreAdminScope;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    isReadOnly: boolean;
    lockInfo: SpaceLockInfo | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    hasPermission(permission: PluginPermission): boolean;
    hasApprovedCapability(capability: PrivilegiertePluginPermission): boolean;
  }

  export interface OeffentlichesBenutzerProfilBasis {
    uuid: string;
    benutzername: string;
    vollerName: string;
    profileVisibility: ProfilSichtbarkeit;
    metadata: Record<string, unknown>;
  }

  export interface PluginPublicKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    isPublicRoute?: boolean;
    isGuestRoute?: boolean;
    guestToken?: string;
    viewer?: BenutzerKonto | null;
    findUserByUsername?: (username: string) => Promise<OeffentlichesBenutzerProfilBasis | null>;
    listProfileTabs?: () => Promise<Array<{ pluginId: PluginId; tab: PluginProfileTabDef }>>;
    getSignedDownloadUrlForSpace?: (params: {
      spaceId: string;
      objectPath: string;
      expiresInSeconds?: number;
    }) => Promise<{ url: string; key: string; expiresIn: number }>;
    getSignedDownloadUrlForUser?: (params: {
      userUuid: string;
      objectPath: string;
      expiresInSeconds?: number;
    }) => Promise<{ url: string; key: string; expiresIn: number }>;
  }

  export interface EntityHookKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    user: BenutzerKonto;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    effectiveRole: SpaceRolle | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    grants?: PluginGrantsScope;
  }

  export interface ResolveEntityRequestItem {
    uri: string;
    entityType: string;
    id: string;
    config?: EntityLinkConfig;
    subjectMode?: EntityPresetSubjectMode;
    subjectUserUuid?: string | null;
  }

  export interface SidelineBackendPlugin {
    manifest: PluginManifest;
    migrations?: readonly PluginSqlMigration[];
    storageProvider?: StorageProviderAdapter;
    storageDriver?: StorageDriverAdapter;
    listThemePresets?: (ctx: {
      pluginId: PluginId;
      manifest: PluginManifest;
      db: PluginDbScope;
    }) => Promise<readonly PluginThemePreset[]>;
    searchEntities?: (
      query: string,
      ctx: {
        pluginId: PluginId;
        manifest: PluginManifest;
        db: PluginDbScope;
        user: BenutzerKonto;
        activeScope: ActiveScope;
        space: SpaceKontext | null;
        memberSpaces: readonly MemberSpaceSummary[];
        grants?: PluginGrantsScope;
      }
    ) => Promise<readonly PluginSearchResultItem[]>;
    listPickableEntities?: (
      params: {
        query: string;
        entityType?: string;
        limit: number;
      },
      ctx: EntityHookKontext
    ) => Promise<readonly PickableEntityItem[]>;
    resolveEntities?: (
      params: {
        requests: readonly ResolveEntityRequestItem[];
      },
      ctx: EntityHookKontext
    ) => Promise<readonly ResolvedEntitySummary[]>;
    exportEntityData?: (
      params: {
        uri: string;
        entityType: string;
        id: string;
        schema: string;
      },
      ctx: EntityHookKontext
    ) => Promise<unknown>;
    notificationChannels?: PluginNotificationChannelDef[];
    deliverNotification?: (
      event: NotificationDispatchEvent,
      ctx: { pluginId: PluginId; manifest: PluginManifest; channelId: string; db: PluginDbScope }
    ) => Promise<{ delivered: number; error?: string }>;
    handleRequest?: (
      req: PluginBackendAnfrage,
      ctx: PluginBackendKontext
    ) => Promise<PluginBackendAntwort>;
    handlePublicRequest?: (
      req: Omit<PluginBackendAnfrage, 'params' | 'scope'>,
      db: PluginDbScope,
      publicCtx: PluginPublicKontext
    ) => Promise<PluginBackendAntwort>;
    handleGuestRequest?: (
      req: Omit<PluginBackendAnfrage, 'params' | 'scope'> & { token: string },
      db: PluginDbScope,
      publicCtx: PluginPublicKontext
    ) => Promise<PluginBackendAntwort>;
  }

  export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin;
  export function definiereBackendPlugin(plugin: SidelineBackendPlugin): SidelineBackendPlugin;
}
