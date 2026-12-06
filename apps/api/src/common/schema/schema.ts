// Generated from PostgreSQL. Apply changes through apps/api/migrations, then refresh this mapping.
import { pgTable, text, timestamp, foreignKey, check, jsonb, uuid, boolean, unique, integer, index, type AnyPgColumn, type PgTableExtraConfigValue, char, numeric, time, bigint, smallint, uniqueIndex, date, bigserial, primaryKey, pgView, customType } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
const citext = customType<{ data: string }>({ dataType: () => 'citext' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });



export const schemaMigrations = pgTable("schema_migrations", {
	name: text().primaryKey().notNull(),
	appliedAt: timestamp("applied_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const configParameters = pgTable("config_parameters", {
	key: text().primaryKey().notNull(),
	value: jsonb(),
	status: text().default('UNSET').notNull(),
	sourceDecision: text("source_decision").notNull(),
	label: text().notNull(),
	description: text(),
	updatedBy: uuid("updated_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "config_parameters_updated_by_fkey"
		}),
	check("config_parameters_status_check", sql`status = ANY (ARRAY['UNSET'::text, 'TEST_VALUE'::text, 'APPROVED'::text])`),
	check("c34_config_value", sql`((status = 'UNSET'::text) = (value IS NULL)) AND (value IS DISTINCT FROM 'null'::jsonb)`),
]);

export const configHistory = pgTable("config_history", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	key: text().notNull(),
	oldValue: jsonb("old_value"),
	newValue: jsonb("new_value"),
	oldStatus: text("old_status"),
	newStatus: text("new_status").notNull(),
	changedBy: uuid("changed_by").notNull(),
	reason: text().notNull(),
	decisionLogRef: text("decision_log_ref"),
	changedAt: timestamp("changed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.key],
			foreignColumns: [configParameters.key],
			name: "config_history_key_fkey"
		}),
	foreignKey({
			columns: [table.changedBy],
			foreignColumns: [users.id],
			name: "config_history_changed_by_fkey"
		}),
]);

export const languages = pgTable("languages", {
	code: text().primaryKey().notNull(),
	nameNative: text("name_native").notNull(),
	nameEn: text("name_en").notNull(),
	script: text().notNull(),
	direction: text().default('ltr').notNull(),
	uiEnabled: boolean("ui_enabled").default(false).notNull(),
	contentEnabled: boolean("content_enabled").default(false).notNull(),
	callEnabled: boolean("call_enabled").default(false).notNull(),
	sttEnabled: boolean("stt_enabled").default(false).notNull(),
	ttsEnabled: boolean("tts_enabled").default(false).notNull(),
	translateEnabled: boolean("translate_enabled").default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	check("languages_direction_check", sql`direction = ANY (ARRAY['ltr'::text, 'rtl'::text])`),
]);

export const users = pgTable("users", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	email: citext("email").notNull(),
	emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: 'string' }).defaultNow(),
	passwordHash: text("password_hash").notNull(),
	displayName: text("display_name").notNull(),
	phoneE164: text("phone_e164").notNull(),
	preferredLanguage: text("preferred_language").default('en').notNull(),
	userKind: text("user_kind").default('buyer').notNull(),
	status: text().default('active').notNull(),
	failedLoginCount: integer("failed_login_count").default(0).notNull(),
	lockedUntil: timestamp("locked_until", { withTimezone: true, mode: 'string' }),
	lastLoginAt: timestamp("last_login_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.preferredLanguage],
			foreignColumns: [languages.code],
			name: "users_preferred_language_fkey"
		}),
	unique("users_email_key").on(table.email),
	check("users_phone_e164_check", sql`phone_e164 ~ '^\+91[6-9][0-9]{9}$'::text`),
	check("users_user_kind_check", sql`user_kind = ANY (ARRAY['buyer'::text, 'staff'::text])`),
	check("users_status_check", sql`status = ANY (ARRAY['active'::text, 'suspended'::text, 'deactivated'::text, 'anonymised'::text])`),
]);

export const staffProfiles = pgTable("staff_profiles", {
	userId: uuid("user_id").primaryKey().notNull(),
	staffRole: text("staff_role").notNull(),
	mustChangePassword: boolean("must_change_password").default(true).notNull(),
	isSeed: boolean("is_seed").default(false).notNull(),
	createdBy: uuid("created_by").notNull(),
	deactivatedAt: timestamp("deactivated_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "staff_profiles_user_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "staff_profiles_created_by_fkey"
		}),
	check("staff_profiles_staff_role_check", sql`staff_role = ANY (ARRAY['admin'::text, 'coordinator'::text])`),
	check("staff_profiles_check", sql`(created_by <> user_id) OR (is_seed AND (staff_role = 'admin'::text))`),
]);

export const areas = pgTable("areas", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	code: text().notNull(),
	name: text().notNull(),
	state: text().notNull(),
	district: text(),
	inPilot: boolean("in_pilot").default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	unique("areas_code_key").on(table.code),
]);

export const permissions = pgTable("permissions", {
	code: text().primaryKey().notNull(),
	description: text().notNull(),
});

export const sessions = pgTable("sessions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	tokenHash: bytea("token_hash").notNull(),
	csrfSecretHash: bytea("csrf_secret_hash").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	idleExpiresAt: timestamp("idle_expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	revokedReason: text("revoked_reason"),
	ipHash: bytea("ip_hash"),
	uaHash: bytea("ua_hash"),
}, (table): PgTableExtraConfigValue[] => [
	index("active_sessions").using("btree", table.userId.asc().nullsLast().op("uuid_ops")).where(sql`(revoked_at IS NULL)`),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "sessions_user_id_fkey"
		}),
	unique("sessions_token_hash_key").on(table.tokenHash),
]);

export const emailVerifications = pgTable("email_verifications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	email: citext("email").notNull(),
	tokenHash: bytea("token_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "email_verifications_user_id_fkey"
		}),
	unique("email_verifications_token_hash_key").on(table.tokenHash),
]);

export const passwordResets = pgTable("password_resets", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	tokenHash: bytea("token_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "password_resets_user_id_fkey"
		}),
	unique("password_resets_token_hash_key").on(table.tokenHash),
]);

export const rateLimits = pgTable("rate_limits", {
	key: text().primaryKey().notNull(),
	hits: integer().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
});

export const makers = pgTable("makers", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	displayName: text("display_name").notNull(),
	biography: text("biography").default('').notNull(),
	techniques: text("techniques").default('').notNull(),
	makerKind: text("maker_kind").default('individual').notNull(),
	areaId: uuid("area_id").notNull(),
	assignedCoordinatorId: uuid("assigned_coordinator_id"),
	storyStatus: text("story_status").default('unconfirmed').notNull(),
	sellingStatus: text("selling_status").default('not_selling').notNull(),
	acceptsCommissions: boolean("accepts_commissions").default(false).notNull(),
	commissionOpenLimit: integer("commission_open_limit"),
	madeForYouEnabled: boolean("made_for_you_enabled").default(false).notNull(),
	primaryLanguage: text("primary_language").notNull(),
	createdFromCandidateId: uuid("created_from_candidate_id"),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "makers_area_id_fkey"
		}),
	foreignKey({
			columns: [table.assignedCoordinatorId],
			foreignColumns: [users.id],
			name: "makers_assigned_coordinator_id_fkey"
		}),
	foreignKey({
			columns: [table.primaryLanguage],
			foreignColumns: [languages.code],
			name: "makers_primary_language_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "makers_created_by_fkey"
		}),
	foreignKey({
			columns: [table.createdFromCandidateId],
			foreignColumns: [candidateMakers.id],
			name: "makers_created_from_candidate_id_fkey"
		}),
	check("makers_maker_kind_check", sql`maker_kind = ANY (ARRAY['individual'::text, 'collective'::text])`),
	check("makers_story_status_check", sql`story_status = ANY (ARRAY['unconfirmed'::text, 'confirmed'::text, 'withdrawn'::text])`),
	check("makers_selling_status_check", sql`selling_status = ANY (ARRAY['not_selling'::text, 'onboarding'::text, 'official_partner'::text, 'paused'::text, 'exited'::text])`),
	check("makers_commission_open_limit_check", sql`commission_open_limit >= 0`),
	check("makers_check", sql`(NOT accepts_commissions) OR (commission_open_limit IS NOT NULL)`),
]);

export const makerPrivate = pgTable("maker_private", {
	makerId: uuid("maker_id").primaryKey().notNull(),
	phoneE164: text("phone_e164"),
	altPhoneE164: text("alt_phone_e164"),
	addressLine: text("address_line"),
	postcode: char({ length: 6 }),
	lat: numeric({ precision: 9, scale:  6 }),
	lng: numeric({ precision: 9, scale:  6 }),
	deviceCapability: text("device_capability"),
	notesInternal: text("notes_internal"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "maker_private_maker_id_fkey"
		}),
]);

export const makerPreferences = pgTable("maker_preferences", {
	makerId: uuid("maker_id").primaryKey().notNull(),
	preferredView: text("preferred_view").default('simple').notNull(),
	channelPref: text("channel_pref").default('mixed').notNull(),
	callWindowStart: time("call_window_start"),
	callWindowEnd: time("call_window_end"),
	timezone: text().default('Asia/Kolkata').notNull(),
	callbackRequested: boolean("callback_requested").default(false).notNull(),
	packingPref: text("packing_pref"),
	optOutCalls: boolean("opt_out_calls").default(false).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "maker_preferences_maker_id_fkey"
		}),
	check("maker_preferences_preferred_view_check", sql`preferred_view = ANY (ARRAY['simple'::text, 'studio'::text])`),
	check("maker_preferences_channel_pref_check", sql`channel_pref = ANY (ARRAY['voice'::text, 'written'::text, 'studio'::text, 'mixed'::text])`),
]);

export const approvals = pgTable("approvals", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	subjectType: text("subject_type").notNull(),
	subjectId: uuid("subject_id").notNull(),
	subjectVersion: integer("subject_version").default(1).notNull(),
	party: text().notNull(),
	actorType: text("actor_type").notNull(),
	actorUserId: uuid("actor_user_id"),
	makerId: uuid("maker_id"),
	tokenId: uuid("token_id"),
	delegationId: uuid("delegation_id"),
	assistingStaffId: uuid("assisting_staff_id"),
	method: text().notNull(),
	language: text().notNull(),
	recordingRef: uuid("recording_ref"),
	consentToRecording: boolean("consent_to_recording"),
	statementText: text("statement_text").notNull(),
	approvedAt: timestamp("approved_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	isSimulated: boolean("is_simulated").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.actorUserId],
			foreignColumns: [users.id],
			name: "approvals_actor_user_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "approvals_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.assistingStaffId],
			foreignColumns: [staffProfiles.userId],
			name: "approvals_assisting_staff_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "approvals_language_fkey"
		}),
	foreignKey({
			columns: [table.recordingRef],
			foreignColumns: [mediaAssets.id],
			name: "approvals_recording_ref_fkey"
		}),
	foreignKey({
			columns: [table.tokenId],
			foreignColumns: [makerTokens.id],
			name: "approvals_token_id_fkey"
		}),
	foreignKey({
			columns: [table.delegationId],
			foreignColumns: [delegations.id],
			name: "approvals_delegation_id_fkey"
		}),
	unique("approvals_subject_type_subject_id_subject_version_party_key").on(table.subjectType, table.subjectId, table.subjectVersion, table.party),
	check("approvals_subject_type_check", sql`subject_type = ANY (ARRAY['maker_profile'::text, 'maker_story'::text, 'maker_selling'::text, 'listing_terms'::text, 'option_set'::text, 'payout_terms'::text, 'custom_capability'::text, 'commission_proposal'::text, 'mfy_spec'::text, 'order_revision'::text, 'delegation'::text, 'recording_consent'::text])`),
	check("approvals_subject_version_check", sql`subject_version > 0`),
	check("approvals_party_check", sql`party = ANY (ARRAY['maker'::text, 'buyer'::text, 'trusted_contact'::text])`),
	check("approvals_actor_type_check", sql`actor_type = ANY (ARRAY['maker'::text, 'buyer'::text, 'trusted_contact'::text, 'staff_assisted'::text])`),
	check("approvals_method_check", sql`method = ANY (ARRAY['otp_simulated'::text, 'otp_real'::text, 'coordinator_assisted_spoken'::text, 'call_keypad'::text, 'call_voice'::text, 'studio_login'::text, 'buyer_web_session'::text])`),
	check("approvals_check", sql`(party <> 'maker'::text) OR (maker_id IS NOT NULL)`),
	check("approvals_check1", sql`(party <> 'buyer'::text) OR (actor_user_id IS NOT NULL)`),
	check("approvals_check2", sql`(actor_type <> 'staff_assisted'::text) OR ((assisting_staff_id IS NOT NULL) AND (method = 'coordinator_assisted_spoken'::text))`),
	check("approvals_check3", sql`(method <> 'coordinator_assisted_spoken'::text) OR ((recording_ref IS NOT NULL) AND (consent_to_recording IS TRUE))`),
	check("approvals_check4", sql`(method <> 'otp_simulated'::text) OR is_simulated`),
	check("approvals_check5", sql`(method <> 'otp_real'::text) OR (NOT is_simulated)`),
]);

export const mediaAssets = pgTable("media_assets", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	ownerType: text("owner_type").notNull(),
	ownerId: uuid("owner_id").notNull(),
	storageKey: text("storage_key").notNull(),
	mime: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bytes: bigint({ mode: "number" }).notNull(),
	width: integer(),
	height: integer(),
	sha256: bytea("sha256").notNull(),
	visibility: text().notNull(),
	variants: jsonb(),
	exifStripped: boolean("exif_stripped").default(true).notNull(),
	uploadedByType: text("uploaded_by_type").notNull(),
	uploadedById: uuid("uploaded_by_id"),
	scanStatus: text("scan_status").default('not_scanned').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("media_owner").using("btree", table.ownerType.asc().nullsLast().op("text_ops"), table.ownerId.asc().nullsLast().op("text_ops")),
	unique("media_assets_storage_key_key").on(table.storageKey),
	check("media_assets_bytes_check", sql`bytes >= 0`),
	check("media_assets_visibility_check", sql`visibility = ANY (ARRAY['public'::text, 'private'::text])`),
]);

export const approvalWithdrawals = pgTable("approval_withdrawals", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	approvalId: uuid("approval_id").notNull(),
	withdrawnByType: text("withdrawn_by_type").notNull(),
	withdrawnById: uuid("withdrawn_by_id"),
	reason: text().notNull(),
	withdrawnAt: timestamp("withdrawn_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.approvalId],
			foreignColumns: [approvals.id],
			name: "approval_withdrawals_approval_id_fkey"
		}),
	unique("approval_withdrawals_approval_id_key").on(table.approvalId),
]);

export const delegations = pgTable("delegations", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	contactName: text("contact_name").notNull(),
	contactPhoneE164: text("contact_phone_e164").notNull(),
	relationship: text(),
	scopes: text().array().notNull(),
	grantedViaApprovalId: uuid("granted_via_approval_id").notNull(),
	validFrom: timestamp("valid_from", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	validUntil: timestamp("valid_until", { withTimezone: true, mode: 'string' }),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	revokedBy: uuid("revoked_by"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "delegations_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.grantedViaApprovalId],
			foreignColumns: [approvals.id],
			name: "delegations_granted_via_approval_id_fkey"
		}),
	check("delegations_scopes_check", sql`scopes <@ ARRAY['view'::text, 'respond_requests'::text, 'approve_terms'::text, 'upload_images'::text, 'receive_calls'::text]`),
]);

export const makerTokens = pgTable("maker_tokens", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	tier: smallint().notNull(),
	tokenHash: bytea("token_hash").notNull(),
	makerId: uuid("maker_id").notNull(),
	delegationId: uuid("delegation_id"),
	purpose: text().notNull(),
	subjectType: text("subject_type"),
	subjectId: uuid("subject_id"),
	subjectVersion: integer("subject_version"),
	secondStepMethod: text("second_step_method"),
	issuedByType: text("issued_by_type").notNull(),
	issuedById: uuid("issued_by_id"),
	deliveryMessageId: uuid("delivery_message_id"),
	issuedAt: timestamp("issued_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	firstUsedAt: timestamp("first_used_at", { withTimezone: true, mode: 'string' }),
	useCount: integer("use_count").default(0).notNull(),
	maxUses: integer("max_uses"),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	revokedBy: uuid("revoked_by"),
	revokedReason: text("revoked_reason"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "maker_tokens_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.delegationId],
			foreignColumns: [delegations.id],
			name: "maker_tokens_delegation_id_fkey"
		}),
	foreignKey({
			columns: [table.deliveryMessageId],
			foreignColumns: [messages.id],
			name: "maker_tokens_delivery_message_id_fkey"
		}),
	unique("maker_tokens_token_hash_key").on(table.tokenHash),
	check("maker_tokens_tier_check", sql`tier = ANY (ARRAY[1, 2, 3])`),
	check("maker_tokens_second_step_method_check", sql`second_step_method = ANY (ARRAY['otp_simulated'::text, 'otp_real'::text, 'coordinator_assisted_spoken'::text, 'call_keypad'::text, 'call_voice'::text, 'studio_login'::text])`),
	check("maker_tokens_issued_by_type_check", sql`issued_by_type = ANY (ARRAY['system'::text, 'staff'::text, 'maker'::text])`),
	check("maker_tokens_check", sql`expires_at > issued_at`),
	check("maker_tokens_check1", sql`((tier = 1) AND (purpose = ANY (ARRAY['availability_response'::text, 'mfy_response'::text, 'commission_turn'::text, 'image_page'::text])) AND (subject_type IS NOT NULL) AND (subject_id IS NOT NULL)) OR ((tier = 2) AND (purpose = 'simple_view'::text) AND (subject_type IS NULL) AND (subject_id IS NULL) AND (subject_version IS NULL)) OR ((tier = 3) AND (purpose = 'binding_approval'::text) AND (subject_type IS NOT NULL) AND (subject_id IS NOT NULL) AND (subject_version IS NOT NULL) AND (NOT (max_uses IS DISTINCT FROM 1)) AND (second_step_method IS NOT NULL))`),
]);

export const tokenUses = pgTable("token_uses", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	tokenId: uuid("token_id").notNull(),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	action: text().notNull(),
	result: text().notNull(),
	ipHash: bytea("ip_hash"),
	uaHash: bytea("ua_hash"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.tokenId],
			foreignColumns: [makerTokens.id],
			name: "token_uses_token_id_fkey"
		}),
	check("token_uses_result_check", sql`result = ANY (ARRAY['ok'::text, 'denied_expired'::text, 'denied_revoked'::text, 'denied_scope'::text, 'denied_tier'::text])`),
]);

export const makerCredentials = pgTable("maker_credentials", {
	makerId: uuid("maker_id").primaryKey().notNull(),
	loginIdentifier: citext("login_identifier").notNull(),
	passwordHash: text("password_hash").notNull(),
	enabled: boolean().default(false).notNull(),
	invitedBy: uuid("invited_by"),
	invitedAt: timestamp("invited_at", { withTimezone: true, mode: 'string' }),
	activatedAt: timestamp("activated_at", { withTimezone: true, mode: 'string' }),
	lastLoginAt: timestamp("last_login_at", { withTimezone: true, mode: 'string' }),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "maker_credentials_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.invitedBy],
			foreignColumns: [users.id],
			name: "maker_credentials_invited_by_fkey"
		}),
	unique("maker_credentials_login_identifier_key").on(table.loginIdentifier),
]);

export const payoutAccounts = pgTable("payout_accounts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	method: text().notNull(),
	accountHolder: text("account_holder").notNull(),
	encryptedDetails: bytea("encrypted_details").notNull(),
	keyVersion: integer("key_version").notNull(),
	last4: text().notNull(),
	verificationStatus: text("verification_status").default('unverified').notNull(),
	verifiedBy: uuid("verified_by"),
	verifiedAt: timestamp("verified_at", { withTimezone: true, mode: 'string' }),
	isActive: boolean("is_active").default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("active_payout_account").using("btree", table.makerId.asc().nullsLast().op("uuid_ops")).where(sql`is_active`),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "payout_accounts_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.verifiedBy],
			foreignColumns: [users.id],
			name: "payout_accounts_verified_by_fkey"
		}),
	check("payout_accounts_method_check", sql`method = ANY (ARRAY['bank_account'::text, 'upi'::text])`),
	check("payout_accounts_verification_status_check", sql`verification_status = ANY (ARRAY['unverified'::text, 'verified'::text, 'failed'::text])`),
]);

export const crafts = pgTable("crafts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	slug: text().notNull(),
	nameEn: text("name_en").notNull(),
	nameHi: text("name_hi"),
	historyText: text("history_text"),
	historyLanguage: text("history_language"),
	regionSummary: text("region_summary"),
	status: text().default('draft').notNull(),
	authoredBy: uuid("authored_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.historyLanguage],
			foreignColumns: [languages.code],
			name: "crafts_history_language_fkey"
		}),
	foreignKey({
			columns: [table.authoredBy],
			foreignColumns: [users.id],
			name: "crafts_authored_by_fkey"
		}),
	unique("crafts_slug_key").on(table.slug),
	check("crafts_status_check", sql`status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])`),
]);

export const craftSources = pgTable("craft_sources", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	craftId: uuid("craft_id").notNull(),
	claimRef: text("claim_ref").notNull(),
	sourceTitle: text("source_title").notNull(),
	sourceUrl: text("source_url"),
	citation: text(),
	addedBy: uuid("added_by"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.craftId],
			foreignColumns: [crafts.id],
			name: "craft_sources_craft_id_fkey"
		}),
	foreignKey({
			columns: [table.addedBy],
			foreignColumns: [users.id],
			name: "craft_sources_added_by_fkey"
		}),
]);

export const candidateMakers = pgTable("candidate_makers", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	label: text().notNull(),
	status: text().default('unassigned').notNull(),
	areaId: uuid("area_id"),
	assignedTo: uuid("assigned_to"),
	makerId: uuid("maker_id"),
	closedReason: text("closed_reason"),
	reopenedAt: timestamp("reopened_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "candidate_makers_area_id_fkey"
		}),
	foreignKey({
			columns: [table.assignedTo],
			foreignColumns: [users.id],
			name: "candidate_makers_assigned_to_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "candidate_makers_maker_id_fkey"
		}),
	check("candidate_makers_status_check", sql`status = ANY (ARRAY['unassigned'::text, 'assigned'::text, 'contact_attempted'::text, 'contacted'::text, 'interested'::text, 'declined'::text, 'unreachable'::text, 'onboarding'::text, 'closed'::text])`),
]);

export const posts = pgTable("posts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	contributorId: uuid("contributor_id"),
	anonymousActorHash: bytea("anonymous_actor_hash"),
	title: text(),
	body: text().notNull(),
	languageCode: text("language_code").notNull(),
	craftId: uuid("craft_id"),
	makerCreditName: text("maker_credit_name"),
	candidateMakerId: uuid("candidate_maker_id"),
	linkedMakerId: uuid("linked_maker_id"),
	approxPlace: text("approx_place"),
	areaId: uuid("area_id"),
	tookPhotos: boolean("took_photos").notNull(),
	knowsMakerHow: text("knows_maker_how"),
	detailsFromMaker: text("details_from_maker"),
	status: text().default('submitted').notNull(),
	trustLabel: text("trust_label").default('community_story').notNull(),
	heldReason: text("held_reason"),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
	search: tsvector("search").generatedAlwaysAs(sql`to_tsvector('simple'::regconfig, ((COALESCE(title, ''::text) || ' '::text) || body))`),
}, (table): PgTableExtraConfigValue[] => [
	index("post_search").using("gin", table.search.asc().nullsLast().op("tsvector_ops")),
	index("post_status").using("btree", table.status.asc().nullsLast().op("text_ops"), table.publishedAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.contributorId],
			foreignColumns: [users.id],
			name: "posts_contributor_id_fkey"
		}),
	foreignKey({
			columns: [table.languageCode],
			foreignColumns: [languages.code],
			name: "posts_language_code_fkey"
		}),
	foreignKey({
			columns: [table.craftId],
			foreignColumns: [crafts.id],
			name: "posts_craft_id_fkey"
		}),
	foreignKey({
			columns: [table.candidateMakerId],
			foreignColumns: [candidateMakers.id],
			name: "posts_candidate_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.linkedMakerId],
			foreignColumns: [makers.id],
			name: "posts_linked_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "posts_area_id_fkey"
		}),
	check("posts_status_check", sql`status = ANY (ARRAY['submitted'::text, 'held'::text, 'published'::text, 'limited'::text, 'hidden'::text, 'removed'::text])`),
	check("posts_trust_label_check", sql`trust_label = ANY (ARRAY['community_story'::text, 'maker_confirmed'::text])`),
	check("posts_check", sql`(contributor_id IS NOT NULL) OR (anonymous_actor_hash IS NOT NULL)`),
	check("posts_check1", sql`(trust_label <> 'maker_confirmed'::text) OR (linked_maker_id IS NOT NULL)`),
]);

export const postPrivateLeads = pgTable("post_private_leads", {
	postId: uuid("post_id").primaryKey().notNull(),
	makerPhoneE164: text("maker_phone_e164"),
	makerAddress: text("maker_address"),
	notes: text(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_private_leads_post_id_fkey"
		}),
]);

export const postComments = pgTable("post_comments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	postId: uuid("post_id").notNull(),
	authorId: uuid("author_id"),
	body: text().notNull(),
	status: text().default('visible').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_comments_post_id_fkey"
		}),
	foreignKey({
			columns: [table.authorId],
			foreignColumns: [users.id],
			name: "post_comments_author_id_fkey"
		}),
	check("post_comments_status_check", sql`status = ANY (ARRAY['visible'::text, 'hidden'::text, 'removed'::text])`),
]);

export const postInterests = pgTable("post_interests", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	postId: uuid("post_id").notNull(),
	userId: uuid("user_id"),
	anonymousActorHash: bytea("anonymous_actor_hash"),
	intent: text().notNull(),
	note: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("unique_post_interest").using("btree", table.postId.asc().nullsLast().op("text_ops"), table.userId.asc().nullsLast().op("uuid_ops"), table.intent.asc().nullsLast().op("text_ops")).where(sql`(user_id IS NOT NULL)`),
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_interests_post_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "post_interests_user_id_fkey"
		}),
	check("post_interests_intent_check", sql`intent = ANY (ARRAY['learn'::text, 'buy_work'::text])`),
	check("post_interests_check", sql`(user_id IS NOT NULL) OR (anonymous_actor_hash IS NOT NULL)`),
]);

export const postClaims = pgTable("post_claims", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	postId: uuid("post_id").notNull(),
	claimantName: text("claimant_name"),
	claimantContact: text("claimant_contact"),
	claimedMakerId: uuid("claimed_maker_id"),
	status: text().default('submitted').notNull(),
	evidenceSummary: text("evidence_summary"),
	assignedTo: uuid("assigned_to"),
	verifiedBy: uuid("verified_by"),
	verifiedAt: timestamp("verified_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_claims_post_id_fkey"
		}),
	foreignKey({
			columns: [table.claimedMakerId],
			foreignColumns: [makers.id],
			name: "post_claims_claimed_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.assignedTo],
			foreignColumns: [users.id],
			name: "post_claims_assigned_to_fkey"
		}),
	foreignKey({
			columns: [table.verifiedBy],
			foreignColumns: [users.id],
			name: "post_claims_verified_by_fkey"
		}),
	check("post_claims_status_check", sql`status = ANY (ARRAY['submitted'::text, 'verifying'::text, 'verified'::text, 'rejected'::text])`),
]);

export const claimActions = pgTable("claim_actions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	claimId: uuid("claim_id").notNull(),
	action: text().notNull(),
	contentText: text("content_text"),
	languageCode: text("language_code"),
	attributedTo: text("attributed_to").default('maker').notNull(),
	approvalId: uuid("approval_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.languageCode],
			foreignColumns: [languages.code],
			name: "claim_actions_language_code_fkey"
		}),
	foreignKey({
			columns: [table.claimId],
			foreignColumns: [postClaims.id],
			name: "claim_actions_claim_id_fkey"
		}),
	foreignKey({
			columns: [table.approvalId],
			foreignColumns: [approvals.id],
			name: "claim_actions_approval_id_fkey"
		}),
	check("claim_actions_attributed_to_check", sql`attributed_to = 'maker'::text`),
	check("claim_actions_action_check", sql`action = ANY (ARRAY['confirm'::text, 'add'::text, 'correct'::text, 'dispute'::text, 'request_removal'::text])`),
]);

export const reports = pgTable("reports", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	targetType: text("target_type").notNull(),
	targetId: uuid("target_id").notNull(),
	reporterUserId: uuid("reporter_user_id"),
	anonymousActorHash: bytea("anonymous_actor_hash"),
	reason: text().notNull(),
	details: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.reporterUserId],
			foreignColumns: [users.id],
			name: "reports_reporter_user_id_fkey"
		}),
	check("reports_target_type_check", sql`target_type = ANY (ARRAY['post'::text, 'comment'::text, 'maker_profile'::text])`),
	check("reports_reason_check", sql`reason = ANY (ARRAY['copied_images'::text, 'false_attribution'::text, 'inaccurate'::text, 'spam'::text, 'offensive'::text, 'duplicate'::text, 'other'::text])`),
	check("reports_check", sql`(reporter_user_id IS NOT NULL) OR (anonymous_actor_hash IS NOT NULL)`),
]);

export const moderationItems = pgTable("moderation_items", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	source: text().notNull(),
	targetType: text("target_type"),
	targetId: uuid("target_id"),
	reportId: uuid("report_id"),
	status: text().default('open').notNull(),
	assignedTo: uuid("assigned_to"),
	caseId: uuid("case_id"),
	openedAt: timestamp("opened_at", { withTimezone: true, mode: 'string' }).defaultNow(),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.reportId],
			foreignColumns: [reports.id],
			name: "moderation_items_report_id_fkey"
		}),
	foreignKey({
			columns: [table.assignedTo],
			foreignColumns: [users.id],
			name: "moderation_items_assigned_to_fkey"
		}),
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "moderation_items_case_id_fkey"
		}),
	check("moderation_items_source_check", sql`source = ANY (ARRAY['report'::text, 'auto_check'::text, 'claim'::text, 'manual'::text])`),
	check("moderation_items_status_check", sql`status = ANY (ARRAY['open'::text, 'in_review'::text, 'clarification_requested'::text, 'resolved'::text])`),
]);

export const moderationActions = pgTable("moderation_actions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	itemId: uuid("item_id").notNull(),
	action: text().notNull(),
	reason: text().notNull(),
	actorId: uuid("actor_id").notNull(),
	mergeIntoPostId: uuid("merge_into_post_id"),
	performedAt: timestamp("performed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.itemId],
			foreignColumns: [moderationItems.id],
			name: "moderation_actions_item_id_fkey"
		}),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [staffProfiles.userId],
			name: "moderation_actions_actor_id_fkey"
		}),
	foreignKey({
			columns: [table.mergeIntoPostId],
			foreignColumns: [posts.id],
			name: "moderation_actions_merge_into_post_id_fkey"
		}),
	check("moderation_actions_action_check", sql`action = ANY (ARRAY['publish'::text, 'limit'::text, 'hide'::text, 'request_clarification'::text, 'merge_duplicate'::text, 'restore'::text, 'remove'::text])`),
]);

export const contentTranslations = pgTable("content_translations", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	entityType: text("entity_type").notNull(),
	entityId: uuid("entity_id").notNull(),
	field: text().notNull(),
	languageCode: text("language_code").notNull(),
	text: text().notNull(),
	origin: text().notNull(),
	authorId: uuid("author_id"),
	reviewedBy: uuid("reviewed_by"),
	provider: text(),
	isSimulated: boolean("is_simulated").default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.languageCode],
			foreignColumns: [languages.code],
			name: "content_translations_language_code_fkey"
		}),
	foreignKey({
			columns: [table.authorId],
			foreignColumns: [users.id],
			name: "content_translations_author_id_fkey"
		}),
	foreignKey({
			columns: [table.reviewedBy],
			foreignColumns: [users.id],
			name: "content_translations_reviewed_by_fkey"
		}),
	unique("content_translations_entity_type_entity_id_field_language_c_key").on(table.entityType, table.entityId, table.field, table.languageCode, table.origin),
	check("content_translations_origin_check", sql`origin = ANY (ARRAY['human'::text, 'machine'::text])`),
	check("content_translations_check", sql`(origin <> 'machine'::text) OR (provider IS NOT NULL)`),
	check("content_translations_check1", sql`(NOT (provider IS DISTINCT FROM 'simulated'::text)) = is_simulated`),
]);

export const mergeSuggestions = pgTable("merge_suggestions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	candidateA: uuid("candidate_a").notNull(),
	candidateB: uuid("candidate_b").notNull(),
	confidence: numeric({ precision: 4, scale:  3 }).notNull(),
	reasons: jsonb().notNull(),
	status: text().default('open').notNull(),
	resolvedBy: uuid("resolved_by"),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.candidateA],
			foreignColumns: [candidateMakers.id],
			name: "merge_suggestions_candidate_a_fkey"
		}),
	foreignKey({
			columns: [table.candidateB],
			foreignColumns: [candidateMakers.id],
			name: "merge_suggestions_candidate_b_fkey"
		}),
	foreignKey({
			columns: [table.resolvedBy],
			foreignColumns: [staffProfiles.userId],
			name: "merge_suggestions_resolved_by_fkey"
		}),
	unique("merge_suggestions_candidate_a_candidate_b_key").on(table.candidateA, table.candidateB),
	check("merge_suggestions_confidence_check", sql`(confidence >= (0)::numeric) AND (confidence <= (1)::numeric)`),
	check("merge_suggestions_status_check", sql`status = ANY (ARRAY['open'::text, 'merged'::text, 'rejected'::text])`),
	check("merge_suggestions_check", sql`candidate_a < candidate_b`),
	check("merge_suggestions_check1", sql`(status <> 'merged'::text) OR (resolved_by IS NOT NULL)`),
]);

export const outreachEvents = pgTable("outreach_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	candidateId: uuid("candidate_id").notNull(),
	eventType: text("event_type").notNull(),
	actorId: uuid("actor_id").notNull(),
	channel: text(),
	outcome: text(),
	notes: text(),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: 'string' }),
	reason: text(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [candidateMakers.id],
			name: "outreach_events_candidate_id_fkey"
		}),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [staffProfiles.userId],
			name: "outreach_events_actor_id_fkey"
		}),
	check("outreach_events_event_type_check", sql`event_type = ANY (ARRAY['assigned'::text, 'attempt'::text, 'contacted'::text, 'interested'::text, 'declined'::text, 'unreachable'::text, 'override_rank'::text, 'reopen'::text, 'onboarding_started'::text, 'closed'::text])`),
	check("outreach_events_check", sql`(event_type <> ALL (ARRAY['override_rank'::text, 'reopen'::text])) OR (reason IS NOT NULL)`),
]);

export const outreachScores = pgTable("outreach_scores", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	candidateId: uuid("candidate_id").notNull(),
	computedAt: timestamp("computed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	configVersion: text("config_version").notNull(),
	total: numeric({ precision: 8, scale:  3 }).notNull(),
	components: jsonb().notNull(),
	reasons: jsonb().notNull(),
	postIds: uuid("post_ids").array().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [candidateMakers.id],
			name: "outreach_scores_candidate_id_fkey"
		}),
]);

export const storePoints = pgTable("store_points", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: text().notNull(),
	areaId: uuid("area_id").notNull(),
	address: text().notNull(),
	isWalkIn: boolean("is_walk_in").default(false).notNull(),
	active: boolean().default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "store_points_area_id_fkey"
		}),
]);

export const pieces = pgTable("pieces", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	kind: text().notNull(),
	title: text().notNull(),
	titleLanguage: text("title_language").notNull(),
	processStory: text("process_story"),
	storyLanguage: text("story_language"),
	materialsText: text("materials_text"),
	dimensionsText: text("dimensions_text"),
	weightG: integer("weight_g"),
	fragility: text(),
	custody: text().notNull(),
	storePointId: uuid("store_point_id"),
	inventoryState: text("inventory_state").default('not_received').notNull(),
	search: tsvector("search").generatedAlwaysAs(sql`to_tsvector('simple'::regconfig, ((title || ' '::text) || COALESCE(materials_text, ''::text)))`),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("pieces_search").using("gin", table.search.asc().nullsLast().op("tsvector_ops")),
	index("pieces_title_trigram").using("gin", table.title.asc().nullsLast().op("gin_trgm_ops")),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "pieces_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.titleLanguage],
			foreignColumns: [languages.code],
			name: "pieces_title_language_fkey"
		}),
	foreignKey({
			columns: [table.storyLanguage],
			foreignColumns: [languages.code],
			name: "pieces_story_language_fkey"
		}),
	foreignKey({
			columns: [table.storePointId],
			foreignColumns: [storePoints.id],
			name: "pieces_store_point_id_fkey"
		}),
	check("pieces_kind_check", sql`kind = ANY (ARRAY['exact_piece'::text, 'design'::text])`),
	check("pieces_fragility_check", sql`fragility = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text])`),
	check("pieces_custody_check", sql`custody = ANY (ARRAY['karigar_store'::text, 'maker'::text])`),
	check("pieces_inventory_state_check", sql`inventory_state = ANY (ARRAY['not_received'::text, 'received'::text, 'in_dispatch'::text, 'dispatched'::text, 'sold'::text])`),
	check("pieces_check", sql`(custody <> 'karigar_store'::text) OR ((store_point_id IS NOT NULL) AND (kind = 'exact_piece'::text))`),
	check("pieces_check1", sql`(kind <> 'design'::text) OR (custody = 'maker'::text)`),
]);

export const listings = pgTable("listings", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	pieceId: uuid("piece_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	listingType: text("listing_type").notNull(),
	status: text().default('draft').notNull(),
	liveTermsVersionId: uuid("live_terms_version_id"),
	pendingTermsVersionId: uuid("pending_terms_version_id"),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("listing_exact_piece").using("btree", table.pieceId.asc().nullsLast().op("uuid_ops")).where(sql`((listing_type = ANY (ARRAY['store_held'::text, 'maker_held'::text])) AND (status <> ALL (ARRAY['withdrawn'::text, 'sold'::text])))`),
	foreignKey({
			columns: [table.liveTermsVersionId],
			foreignColumns: [listingTermsVersions.id],
			name: "listings_live_terms_version_id_fkey"
		}),
	foreignKey({
			columns: [table.pendingTermsVersionId],
			foreignColumns: [listingTermsVersions.id],
			name: "listings_pending_terms_version_id_fkey"
		}),
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "listings_piece_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "listings_maker_id_fkey"
		}),
	check("listings_listing_type_check", sql`listing_type = ANY (ARRAY['store_held'::text, 'maker_held'::text, 'made_for_you'::text, 'commission'::text])`),
	check("listings_status_check", sql`status = ANY (ARRAY['draft'::text, 'awaiting_maker_approval'::text, 'approved_unpublished'::text, 'published'::text, 'paused'::text, 'sold'::text, 'withdrawn'::text])`),
	check("listings_check", sql`(status <> 'published'::text) OR (live_terms_version_id IS NOT NULL)`),
]);

export const listingTermsVersions = pgTable("listing_terms_versions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	versionNo: integer("version_no").notNull(),
	title: text().notNull(),
	bodyLanguage: text("body_language").notNull(),
	description: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	makerPayoutPaise: bigint("maker_payout_paise", { mode: "number" }).notNull(),
	feeLines: jsonb("fee_lines").notNull(),
	shippingEstimate: jsonb("shipping_estimate"),
	dispatchEstimateDaysMin: integer("dispatch_estimate_days_min"),
	dispatchEstimateDaysMax: integer("dispatch_estimate_days_max"),
	makingEstimateDaysMin: integer("making_estimate_days_min"),
	makingEstimateDaysMax: integer("making_estimate_days_max"),
	packingBy: text("packing_by").notNull(),
	availabilityModel: text("availability_model").notNull(),
	custodyStatement: text("custody_statement").notNull(),
	policyTextVersion: text("policy_text_version").notNull(),
	optionSetId: uuid("option_set_id"),
	capacityLimit: integer("capacity_limit"),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_terms_versions_listing_id_fkey"
		}),
	foreignKey({
			columns: [table.bodyLanguage],
			foreignColumns: [languages.code],
			name: "listing_terms_versions_body_language_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "listing_terms_versions_created_by_fkey"
		}),
	unique("listing_terms_versions_id_option_set_id_key").on(table.id, table.optionSetId),
	unique("listing_terms_versions_listing_id_version_no_key").on(table.listingId, table.versionNo),
	check("listing_terms_versions_version_no_check", sql`version_no > 0`),
	check("listing_terms_versions_price_paise_check", sql`price_paise >= 0`),
	check("listing_terms_versions_check", sql`(maker_payout_paise >= 0) AND (maker_payout_paise <= price_paise)`),
	check("listing_terms_versions_packing_by_check", sql`packing_by = ANY (ARRAY['maker'::text, 'karigar'::text])`),
	check("listing_terms_versions_availability_model_check", sql`availability_model = ANY (ARRAY['exact_piece'::text, 'made_to_order'::text, 'slots'::text])`),
]);

export const optionGroups = pgTable("option_groups", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	setId: uuid("set_id").notNull(),
	listingTermsVersionId: uuid("listing_terms_version_id").notNull(),
	code: text().notNull(),
	labelEn: text("label_en").notNull(),
	labelHi: text("label_hi"),
	required: boolean().default(true).notNull(),
	position: integer().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.setId, table.listingTermsVersionId],
			foreignColumns: [listingTermsVersions.id, listingTermsVersions.optionSetId],
			name: "option_groups_listing_terms_version_id_set_id_fkey"
		}),
	unique("option_groups_set_id_code_key").on(table.setId, table.code),
]);

export const optionValues = pgTable("option_values", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	groupId: uuid("group_id").notNull(),
	code: text().notNull(),
	labelEn: text("label_en").notNull(),
	labelHi: text("label_hi"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	priceDeltaPaise: bigint("price_delta_paise", { mode: "number" }).default(0).notNull(),
	makingDaysDelta: integer("making_days_delta").default(0).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	makerPayoutDeltaPaise: bigint("maker_payout_delta_paise", { mode: "number" }).default(0).notNull(),
	sort: integer(),
	active: boolean().default(true).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.groupId],
			foreignColumns: [optionGroups.id],
			name: "option_values_group_id_fkey"
		}),
	unique("option_values_group_id_code_key").on(table.groupId, table.code),
]);

export const optionRules = pgTable("option_rules", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	setId: uuid("set_id").notNull(),
	ruleType: text("rule_type").notNull(),
	valueAId: uuid("value_a_id").notNull(),
	valueBId: uuid("value_b_id").notNull(),
	messageEn: text("message_en"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.valueAId],
			foreignColumns: [optionValues.id],
			name: "option_rules_value_a_id_fkey"
		}),
	foreignKey({
			columns: [table.valueBId],
			foreignColumns: [optionValues.id],
			name: "option_rules_value_b_id_fkey"
		}),
	check("option_rules_rule_type_check", sql`rule_type = ANY (ARRAY['incompatible'::text, 'requires'::text])`),
	check("option_rules_check", sql`value_a_id <> value_b_id`),
]);

export const capacitySlots = pgTable("capacity_slots", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	totalSlots: integer("total_slots").notNull(),
	reservedSlots: integer("reserved_slots").default(0).notNull(),
	windowStart: date("window_start"),
	windowEnd: date("window_end"),
	committedByApprovalId: uuid("committed_by_approval_id").notNull(),
	ruleRef: text("rule_ref"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "capacity_slots_listing_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "capacity_slots_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.committedByApprovalId],
			foreignColumns: [approvals.id],
			name: "capacity_slots_committed_by_approval_id_fkey"
		}),
	check("capacity_slots_total_slots_check", sql`total_slots > 0`),
	check("capacity_slots_check", sql`(reserved_slots >= 0) AND (reserved_slots <= total_slots)`),
]);

export const taxonomyTerms = pgTable("taxonomy_terms", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	kind: text().notNull(),
	slug: text().notNull(),
	labelEn: text("label_en").notNull(),
	labelHi: text("label_hi"),
}, (table): PgTableExtraConfigValue[] => [
	unique("taxonomy_terms_kind_slug_key").on(table.kind, table.slug),
]);

export const searchSynonyms = pgTable("search_synonyms", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	term: text().notNull(),
	equivalent: text().notNull(),
	languageCode: text("language_code"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.languageCode],
			foreignColumns: [languages.code],
			name: "search_synonyms_language_code_fkey"
		}),
	unique("search_synonyms_term_equivalent_key").on(table.term, table.equivalent),
]);

export const idempotencyKeys = pgTable("idempotency_keys", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	scope: text().notNull(),
	route: text().notNull(),
	key: text().notNull(),
	requestHash: text("request_hash").notNull(),
	responseStatus: integer("response_status"),
	responseBody: jsonb("response_body"),
	lockedAt: timestamp("locked_at", { withTimezone: true, mode: 'string' }),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	unique("idempotency_keys_scope_route_key_key").on(table.scope, table.route, table.key),
]);

export const orderTermsSnapshots = pgTable("order_terms_snapshots", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	listingTermsVersionId: uuid("listing_terms_version_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
	feeLines: jsonb("fee_lines").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	buyerTotalPaise: bigint("buyer_total_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	makerPayoutPaise: bigint("maker_payout_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	shippingPaise: bigint("shipping_paise", { mode: "number" }).notNull(),
	optionSelection: jsonb("option_selection"),
	specCard: jsonb("spec_card"),
	makingEstimate: jsonb("making_estimate"),
	dispatchEstimate: jsonb("dispatch_estimate"),
	acceptanceRule: text("acceptance_rule").notNull(),
	paymentRule: text("payment_rule").notNull(),
	windows: jsonb().notNull(),
	policyTextVersion: text("policy_text_version").notNull(),
	custodyStatement: text("custody_statement").notNull(),
	language: text().notNull(),
	shownToBuyerAt: timestamp("shown_to_buyer_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.listingTermsVersionId],
			foreignColumns: [listingTermsVersions.id],
			name: "order_terms_snapshots_listing_terms_version_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "order_terms_snapshots_language_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "order_terms_snapshots_order_id_fkey"
		}),
	check("order_terms_snapshots_price_paise_check", sql`price_paise >= 0`),
	check("order_terms_snapshots_maker_payout_paise_check", sql`maker_payout_paise >= 0`),
	check("order_terms_snapshots_shipping_paise_check", sql`shipping_paise >= 0`),
	check("order_terms_snapshots_acceptance_rule_check", sql`acceptance_rule = ANY (ARRAY['exact_piece_confirm'::text, 'maker_acceptance'::text, 'committed_slot'::text])`),
	check("order_terms_snapshots_check", sql`buyer_total_paise = ((price_paise + shipping_paise) + buyer_fees(fee_lines))`),
]);

export const orders = pgTable("orders", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderNo: text("order_no").notNull(),
	orderType: text("order_type").notNull(),
	buyerId: uuid("buyer_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	listingId: uuid("listing_id").notNull(),
	pieceId: uuid("piece_id").notNull(),
	termsSnapshotId: uuid("terms_snapshot_id").notNull(),
	quantity: integer().default(1).notNull(),
	status: text().notNull(),
	cancelReason: text("cancel_reason"),
	cancelledByType: text("cancelled_by_type"),
	shipTo: jsonb("ship_to").notNull(),
	shipPincode: char("ship_pincode", { length: 6 }).notNull(),
	placedAt: timestamp("placed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	paidAt: timestamp("paid_at", { withTimezone: true, mode: 'string' }),
	deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: 'string' }),
	responseDueAt: timestamp("response_due_at", { withTimezone: true, mode: 'string' }),
	paymentDueAt: timestamp("payment_due_at", { withTimezone: true, mode: 'string' }),
	idempotencyKey: text("idempotency_key").notNull(),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("buyer_orders").using("btree", table.buyerId.asc().nullsLast().op("timestamptz_ops"), table.placedAt.desc().nullsFirst().op("uuid_ops")),
	index("maker_orders").using("btree", table.makerId.asc().nullsLast().op("uuid_ops"), table.status.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("uq_orders_exact_piece_live").using("btree", table.pieceId.asc().nullsLast().op("uuid_ops")).where(sql`((order_type = ANY (ARRAY['store_held'::text, 'maker_held'::text])) AND (status <> 'cancelled'::text))`),
	foreignKey({
			columns: [table.buyerId],
			foreignColumns: [users.id],
			name: "orders_buyer_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "orders_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "orders_listing_id_fkey"
		}),
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "orders_piece_id_fkey"
		}),
	foreignKey({
			columns: [table.termsSnapshotId],
			foreignColumns: [orderTermsSnapshots.id],
			name: "orders_terms_snapshot_id_fkey"
		}),
	foreignKey({
			columns: [table.shipPincode],
			foreignColumns: [serviceablePincodes.pincode],
			name: "orders_ship_pincode_fkey"
		}),
	unique("orders_order_no_key").on(table.orderNo),
	unique("orders_buyer_id_idempotency_key_key").on(table.buyerId, table.idempotencyKey),
	check("orders_order_type_check", sql`order_type = ANY (ARRAY['store_held'::text, 'maker_held'::text, 'made_for_you'::text])`),
	check("orders_check", sql`(quantity >= 1) AND ((order_type = 'made_for_you'::text) OR (quantity = 1))`),
	check("orders_check1", sql`((order_type = 'store_held'::text) AND (status = ANY (ARRAY['reserved'::text, 'paid'::text, 'preparing'::text, 'packed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text, 'exception'::text, 'disputed'::text]))) OR ((order_type = 'maker_held'::text) AND (status = ANY (ARRAY['availability_pending'::text, 'awaiting_payment'::text, 'paid'::text, 'awaiting_collection'::text, 'packed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text, 'exception'::text, 'disputed'::text]))) OR ((order_type = 'made_for_you'::text) AND (status = ANY (ARRAY['spec_submitted'::text, 'awaiting_maker_acceptance'::text, 'accepted_payment_due'::text, 'in_production'::text, 'awaiting_revision_approvals'::text, 'packed'::text, 'shipped'::text, 'delivered'::text, 'declined'::text, 'timed_out'::text, 'expired'::text, 'cancelled'::text, 'exception'::text, 'disputed'::text])))`),
]);

export const serviceablePincodes = pgTable("serviceable_pincodes", {
	pincode: char({ length: 6 }).primaryKey().notNull(),
	state: text().notNull(),
	district: text(),
	deliverySupported: boolean("delivery_supported").default(false).notNull(),
	estDaysMin: integer("est_days_min"),
	estDaysMax: integer("est_days_max"),
	notes: text(),
}, (table): PgTableExtraConfigValue[] => [
	check("serviceable_pincodes_pincode_check", sql`pincode ~ '^[1-9][0-9]{5}$'::text`),
]);

export const reservations = pgTable("reservations", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	pieceId: uuid("piece_id").notNull(),
	status: text().default('active').notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	releasedReason: text("released_reason"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("uq_reservations_active_piece").using("btree", table.pieceId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'active'::text)`),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "reservations_order_id_fkey"
		}),
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "reservations_piece_id_fkey"
		}),
	unique("reservations_order_id_key").on(table.orderId),
	check("reservations_status_check", sql`status = ANY (ARRAY['active'::text, 'converted'::text, 'released'::text, 'expired'::text])`),
]);

export const availabilityRequests = pgTable("availability_requests", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	listingId: uuid("listing_id").notNull(),
	pieceId: uuid("piece_id").notNull(),
	buyerId: uuid("buyer_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	status: text().default('awaiting_response').notNull(),
	responseDueAt: timestamp("response_due_at", { withTimezone: true, mode: 'string' }).notNull(),
	paymentDueAt: timestamp("payment_due_at", { withTimezone: true, mode: 'string' }),
	respondedAt: timestamp("responded_at", { withTimezone: true, mode: 'string' }),
	responseSource: text("response_source"),
	responseTokenId: uuid("response_token_id"),
	responseCallId: uuid("response_call_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("uq_avail_active_listing").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['awaiting_response'::text, 'available_awaiting_payment'::text]))`),
	uniqueIndex("uq_avail_active_piece").using("btree", table.pieceId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['awaiting_response'::text, 'available_awaiting_payment'::text]))`),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "availability_requests_order_id_fkey"
		}),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "availability_requests_listing_id_fkey"
		}),
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "availability_requests_piece_id_fkey"
		}),
	foreignKey({
			columns: [table.buyerId],
			foreignColumns: [users.id],
			name: "availability_requests_buyer_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "availability_requests_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.responseTokenId],
			foreignColumns: [makerTokens.id],
			name: "availability_requests_response_token_id_fkey"
		}),
	foreignKey({
			columns: [table.responseCallId],
			foreignColumns: [callAttempts.id],
			name: "availability_requests_response_call_id_fkey"
		}),
	unique("availability_requests_order_id_key").on(table.orderId),
	check("availability_requests_status_check", sql`status = ANY (ARRAY['awaiting_response'::text, 'available_awaiting_payment'::text, 'unavailable'::text, 'timed_out'::text, 'cancelled'::text, 'expired'::text, 'paid'::text])`),
	check("availability_requests_response_source_check", sql`response_source = ANY (ARRAY['token'::text, 'call'::text, 'studio'::text, 'staff_assisted'::text])`),
	check("availability_requests_check", sql`(status <> 'available_awaiting_payment'::text) OR ((payment_due_at IS NOT NULL) AND (responded_at IS NOT NULL))`),
	check("availability_requests_check1", sql`(status <> ALL (ARRAY['available_awaiting_payment'::text, 'unavailable'::text])) OR (response_source IS NOT NULL)`),
]);

export const custodyEvents = pgTable("custody_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	pieceId: uuid("piece_id").notNull(),
	orderId: uuid("order_id"),
	kind: text().notNull(),
	actorId: uuid("actor_id").notNull(),
	actorRole: text("actor_role").notNull(),
	locationRef: text("location_ref"),
	storePointId: uuid("store_point_id"),
	condition: text(),
	notes: text(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	recordedAt: timestamp("recorded_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	isSimulated: boolean("is_simulated").default(false).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "custody_events_piece_id_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "custody_events_order_id_fkey"
		}),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "custody_events_actor_id_fkey"
		}),
	foreignKey({
			columns: [table.storePointId],
			foreignColumns: [storePoints.id],
			name: "custody_events_store_point_id_fkey"
		}),
	check("custody_events_kind_check", sql`kind = ANY (ARRAY['received_into_custody'::text, 'condition_checked'::text, 'collected_from_maker'::text, 'packed'::text, 'handed_to_carrier'::text, 'delivered_to_buyer'::text, 'delivery_failed'::text, 'returned_to_custody'::text, 'damage_found'::text])`),
	check("custody_events_condition_check", sql`condition = ANY (ARRAY['ok'::text, 'minor_issue'::text, 'damaged'::text])`),
	check("custody_events_check", sql`(kind <> ALL (ARRAY['received_into_custody'::text, 'condition_checked'::text, 'packed'::text, 'damage_found'::text])) OR (condition IS NOT NULL)`),
]);

export const evidenceFiles = pgTable("evidence_files", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	custodyEventId: uuid("custody_event_id"),
	caseId: uuid("case_id"),
	mediaId: uuid("media_id").notNull(),
	kind: text().notNull(),
	uploadedBy: uuid("uploaded_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.custodyEventId],
			foreignColumns: [custodyEvents.id],
			name: "evidence_files_custody_event_id_fkey"
		}),
	foreignKey({
			columns: [table.mediaId],
			foreignColumns: [mediaAssets.id],
			name: "evidence_files_media_id_fkey"
		}),
	foreignKey({
			columns: [table.uploadedBy],
			foreignColumns: [users.id],
			name: "evidence_files_uploaded_by_fkey"
		}),
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "evidence_files_case_id_fkey"
		}),
	check("evidence_files_kind_check", sql`kind = ANY (ARRAY['condition_photo'::text, 'packaging_photo'::text, 'delivery_proof'::text, 'damage_photo_buyer'::text])`),
	check("evidence_files_check", sql`num_nonnulls(custody_event_id, case_id) = 1`),
]);

export const shipments = pgTable("shipments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	carrier: text(),
	trackingRef: text("tracking_ref"),
	shipFromType: text("ship_from_type").notNull(),
	status: text().default('created').notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	shippingPaise: bigint("shipping_paise", { mode: "number" }).notNull(),
	estimatedDelivery: date("estimated_delivery"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "shipments_order_id_fkey"
		}),
	check("shipments_ship_from_type_check", sql`ship_from_type = ANY (ARRAY['karigar_store'::text, 'maker'::text])`),
	check("shipments_status_check", sql`status = ANY (ARRAY['created'::text, 'handed_over'::text, 'in_transit'::text, 'delivered'::text, 'failed'::text, 'returned'::text])`),
	check("shipments_shipping_paise_check", sql`shipping_paise >= 0`),
]);

export const orderRevisions = pgTable("order_revisions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	fromSnapshotId: uuid("from_snapshot_id").notNull(),
	toSnapshotId: uuid("to_snapshot_id").notNull(),
	status: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "order_revisions_order_id_fkey"
		}),
	foreignKey({
			columns: [table.fromSnapshotId],
			foreignColumns: [orderTermsSnapshots.id],
			name: "order_revisions_from_snapshot_id_fkey"
		}),
	foreignKey({
			columns: [table.toSnapshotId],
			foreignColumns: [orderTermsSnapshots.id],
			name: "order_revisions_to_snapshot_id_fkey"
		}),
	check("order_revisions_status_check", sql`status = ANY (ARRAY['proposed'::text, 'buyer_approved'::text, 'maker_approved'::text, 'both_approved'::text, 'rejected'::text])`),
]);

export const feeDisclosures = pgTable("fee_disclosures", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	subjectType: text("subject_type").notNull(),
	subjectId: uuid("subject_id").notNull(),
	lines: jsonb().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	totalPaise: bigint("total_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	makerPayoutPaise: bigint("maker_payout_paise", { mode: "number" }),
	feeScheduleRef: text("fee_schedule_ref"),
	shownToBuyerAt: timestamp("shown_to_buyer_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	shownToMakerAt: timestamp("shown_to_maker_at", { withTimezone: true, mode: 'string' }),
	language: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "fee_disclosures_language_fkey"
		}),
	check("fee_disclosures_subject_type_check", sql`subject_type = ANY (ARRAY['order'::text, 'commission_proposal'::text, 'visual_brief'::text])`),
	check("fee_disclosures_total_paise_check", sql`total_paise >= 0`),
]);

export const payments = pgTable("payments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	subjectType: text("subject_type").notNull(),
	orderId: uuid("order_id"),
	commissionId: uuid("commission_id"),
	visualBriefId: uuid("visual_brief_id"),
	payerId: uuid("payer_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
	currency: char({ length: 3 }).default('INR').notNull(),
	status: text().default('created').notNull(),
	provider: text().notNull(),
	providerRef: text("provider_ref"),
	isSimulated: boolean("is_simulated").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	snapshotTotalPaise: bigint("snapshot_total_paise", { mode: "number" }).notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }),
	succeededAt: timestamp("succeeded_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("open_commission_payment").using("btree", table.commissionId.asc().nullsLast().op("text_ops"), table.subjectType.asc().nullsLast().op("uuid_ops")).where(sql`((status = ANY (ARRAY['created'::text, 'pending'::text, 'succeeded'::text])) AND (commission_id IS NOT NULL))`),
	uniqueIndex("open_order_payment").using("btree", table.orderId.asc().nullsLast().op("uuid_ops")).where(sql`((status = ANY (ARRAY['created'::text, 'pending'::text])) AND (subject_type = 'order'::text))`),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "payments_order_id_fkey"
		}),
	foreignKey({
			columns: [table.payerId],
			foreignColumns: [users.id],
			name: "payments_payer_id_fkey"
		}),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "payments_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.visualBriefId],
			foreignColumns: [visualBriefDeliveries.id],
			name: "payments_visual_brief_id_fkey"
		}),
	unique("payments_provider_provider_ref_key").on(table.provider, table.providerRef),
	check("payments_subject_type_check", sql`subject_type = ANY (ARRAY['order'::text, 'commission_advance'::text, 'commission_balance'::text, 'visual_brief'::text])`),
	check("payments_amount_paise_check", sql`amount_paise > 0`),
	check("payments_currency_check", sql`currency = 'INR'::bpchar`),
	check("payments_status_check", sql`status = ANY (ARRAY['created'::text, 'pending'::text, 'succeeded'::text, 'failed'::text, 'expired'::text, 'refunded'::text, 'partially_refunded'::text])`),
	check("payments_check", sql`(provider = 'simulated'::text) = is_simulated`),
	check("payments_check1", sql`num_nonnulls(order_id, commission_id, visual_brief_id) = 1`),
	check("payments_check2", sql`((subject_type = 'order'::text) AND (order_id IS NOT NULL)) OR ((subject_type = 'visual_brief'::text) AND (visual_brief_id IS NOT NULL)) OR ((subject_type = ANY (ARRAY['commission_advance'::text, 'commission_balance'::text])) AND (commission_id IS NOT NULL))`),
	check("payments_check3", sql`amount_paise = snapshot_total_paise`),
]);

export const paymentAttempts = pgTable("payment_attempts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	paymentId: uuid("payment_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	providerRef: text("provider_ref"),
	status: text().notNull(),
	failureCode: text("failure_code"),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.paymentId],
			foreignColumns: [payments.id],
			name: "payment_attempts_payment_id_fkey"
		}),
	unique("payment_attempts_idempotency_key_key").on(table.idempotencyKey),
	check("payment_attempts_status_check", sql`status = ANY (ARRAY['initiated'::text, 'pending'::text, 'succeeded'::text, 'failed'::text])`),
]);

export const webhookEvents = pgTable("webhook_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	provider: text().notNull(),
	providerEventId: text("provider_event_id").notNull(),
	kind: text().notNull(),
	signatureValid: boolean("signature_valid").notNull(),
	payload: jsonb().notNull(),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }),
	outcome: text(),
	isSimulated: boolean("is_simulated").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	unique("webhook_events_provider_provider_event_id_key").on(table.provider, table.providerEventId),
	check("webhook_events_kind_check", sql`kind = ANY (ARRAY['payment'::text, 'call'::text, 'message'::text])`),
	check("webhook_events_outcome_check", sql`outcome = ANY (ARRAY['applied'::text, 'duplicate_ignored'::text, 'late_to_case'::text, 'rejected'::text, 'ignored_illegal_transition'::text])`),
	check("webhook_events_check", sql`(provider = 'simulated'::text) = is_simulated`),
]);

export const payouts = pgTable("payouts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	payoutAccountId: uuid("payout_account_id").notNull(),
	orderId: uuid("order_id"),
	commissionId: uuid("commission_id"),
	kind: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
	status: text().default('pending').notNull(),
	dueAt: timestamp("due_at", { withTimezone: true, mode: 'string' }),
	paidAt: timestamp("paid_at", { withTimezone: true, mode: 'string' }),
	holdReason: text("hold_reason"),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "payouts_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.payoutAccountId],
			foreignColumns: [payoutAccounts.id],
			name: "payouts_payout_account_id_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "payouts_order_id_fkey"
		}),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "payouts_commission_id_fkey"
		}),
	check("payouts_kind_check", sql`kind = ANY (ARRAY['sale_payout'::text, 'materials_advance'::text, 'balance_payout'::text])`),
	check("payouts_amount_paise_check", sql`amount_paise > 0`),
	check("payouts_status_check", sql`status = ANY (ARRAY['pending'::text, 'scheduled'::text, 'paid'::text, 'failed'::text, 'held'::text, 'reversed'::text])`),
]);

export const refunds = pgTable("refunds", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	paymentId: uuid("payment_id").notNull(),
	kind: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
	reasonCode: text("reason_code").notNull(),
	status: text().default('requested').notNull(),
	caseId: uuid("case_id"),
	approvedBy: uuid("approved_by"),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	issuedAt: timestamp("issued_at", { withTimezone: true, mode: 'string' }),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.paymentId],
			foreignColumns: [payments.id],
			name: "refunds_payment_id_fkey"
		}),
	foreignKey({
			columns: [table.approvedBy],
			foreignColumns: [staffProfiles.userId],
			name: "refunds_approved_by_fkey"
		}),
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "refunds_case_id_fkey"
		}),
	check("refunds_amount_paise_check", sql`amount_paise > 0`),
	check("refunds_kind_check", sql`kind = ANY (ARRAY['order'::text, 'commission'::text, 'visual_brief'::text])`),
	check("refunds_reason_code_check", sql`length(reason_code) > 0`),
	check("refunds_status_check", sql`status = ANY (ARRAY['requested'::text, 'approved'::text, 'issued'::text, 'failed'::text])`),
	check("refunds_check", sql`(status <> ALL (ARRAY['approved'::text, 'issued'::text])) OR (approved_by IS NOT NULL)`),
]);

export const ledgerEntries = pgTable("ledger_entries", {
	id: bigserial({ mode: "bigint" }).primaryKey().notNull(),
	entryGroupId: uuid("entry_group_id").notNull(),
	account: text().notNull(),
	direction: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
	paymentId: uuid("payment_id"),
	refundId: uuid("refund_id"),
	payoutId: uuid("payout_id"),
	orderId: uuid("order_id"),
	commissionId: uuid("commission_id"),
	memo: text(),
	isSimulated: boolean("is_simulated").notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("ledger_group").using("btree", table.entryGroupId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "ledger_entries_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.paymentId],
			foreignColumns: [payments.id],
			name: "ledger_entries_payment_id_fkey"
		}),
	foreignKey({
			columns: [table.refundId],
			foreignColumns: [refunds.id],
			name: "ledger_entries_refund_id_fkey"
		}),
	foreignKey({
			columns: [table.payoutId],
			foreignColumns: [payouts.id],
			name: "ledger_entries_payout_id_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "ledger_entries_order_id_fkey"
		}),
	check("ledger_entries_account_check", sql`account = ANY (ARRAY['buyer_receivable'::text, 'karigar_clearing'::text, 'karigar_fee_revenue'::text, 'maker_payable'::text, 'delivery_payable'::text, 'visual_brief_revenue'::text, 'refund_payable'::text, 'payout_cash'::text])`),
	check("ledger_entries_direction_check", sql`direction = ANY (ARRAY['debit'::text, 'credit'::text])`),
	check("ledger_entries_amount_paise_check", sql`amount_paise > 0`),
]);

export const commissions = pgTable("commissions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionNo: text("commission_no").notNull(),
	buyerId: uuid("buyer_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	status: text().default('draft').notNull(),
	currentProposalId: uuid("current_proposal_id"),
	agreedProposalId: uuid("agreed_proposal_id"),
	imagePageViewedAt: timestamp("image_page_viewed_at", { withTimezone: true, mode: 'string' }),
	referencesReviewedAt: timestamp("references_reviewed_at", { withTimezone: true, mode: 'string' }),
	referencesReviewedVia: text("references_reviewed_via"),
	shipTo: jsonb("ship_to"),
	shipPincode: char("ship_pincode", { length: 6 }),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.buyerId],
			foreignColumns: [users.id],
			name: "commissions_buyer_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "commissions_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.shipPincode],
			foreignColumns: [serviceablePincodes.pincode],
			name: "commissions_ship_pincode_fkey"
		}),
	foreignKey({
			columns: [table.currentProposalId],
			foreignColumns: [proposals.id],
			name: "commissions_current_proposal_id_fkey"
		}),
	foreignKey({
			columns: [table.agreedProposalId],
			foreignColumns: [proposals.id],
			name: "commissions_agreed_proposal_id_fkey"
		}),
	unique("commissions_commission_no_key").on(table.commissionNo),
	check("commissions_status_check", sql`status = ANY (ARRAY['draft'::text, 'request_sent'::text, 'maker_interested'::text, 'proposal_sent'::text, 'both_approved_advance_due'::text, 'in_progress'::text, 'ready'::text, 'dispatched'::text, 'delivered'::text, 'declined'::text, 'withdrawn'::text, 'expired'::text, 'cancelled'::text, 'disputed'::text])`),
	check("commissions_references_reviewed_via_check", sql`references_reviewed_via = ANY (ARRAY['image_page'::text, 'printout_shown'::text])`),
	check("commissions_check", sql`(agreed_proposal_id IS NULL) OR (status <> ALL (ARRAY['draft'::text, 'request_sent'::text, 'maker_interested'::text]))`),
]);

export const commissionBriefs = pgTable("commission_briefs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionId: uuid("commission_id").notNull(),
	briefVersion: integer("brief_version").default(1).notNull(),
	objectUse: text("object_use").notNull(),
	dimensionsText: text("dimensions_text"),
	materialText: text("material_text"),
	colourText: text("colour_text"),
	mustHaves: text("must_haves"),
	flexiblePoints: text("flexible_points"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	budgetMinPaise: bigint("budget_min_paise", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	budgetMaxPaise: bigint("budget_max_paise", { mode: "number" }),
	desiredDate: date("desired_date"),
	source: text().notNull(),
	aiDraftRef: uuid("ai_draft_ref"),
	buyerConfirmedAt: timestamp("buyer_confirmed_at", { withTimezone: true, mode: 'string' }).notNull(),
	language: text().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "commission_briefs_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "commission_briefs_language_fkey"
		}),
	unique("commission_briefs_commission_id_brief_version_key").on(table.commissionId, table.briefVersion),
	check("commission_briefs_brief_version_check", sql`brief_version > 0`),
	check("commission_briefs_budget_min_paise_check", sql`budget_min_paise >= 0`),
	check("commission_briefs_check", sql`budget_max_paise >= budget_min_paise`),
	check("commission_briefs_source_check", sql`source = ANY (ARRAY['form'::text, 'dictated_ai_draft'::text])`),
]);

export const briefImages = pgTable("brief_images", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	briefId: uuid("brief_id").notNull(),
	mediaId: uuid("media_id").notNull(),
	note: text().default('').notNull(),
	role: text().notNull(),
	visuallyEssential: boolean("visually_essential").default(false).notNull(),
	position: integer().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.briefId],
			foreignColumns: [commissionBriefs.id],
			name: "brief_images_brief_id_fkey"
		}),
	foreignKey({
			columns: [table.mediaId],
			foreignColumns: [mediaAssets.id],
			name: "brief_images_media_id_fkey"
		}),
	check("brief_images_role_check", sql`role = ANY (ARRAY['shape_only'::text, 'colour_inspiration'::text, 'material'::text, 'general'::text])`),
]);

export const threadTurns = pgTable("thread_turns", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionId: uuid("commission_id").notNull(),
	seq: integer().notNull(),
	speaker: text().notNull(),
	originalLanguage: text("original_language").notNull(),
	originalText: text("original_text"),
	originalAudioMediaId: uuid("original_audio_media_id"),
	translatedText: text("translated_text"),
	translatedLanguage: text("translated_language"),
	translationId: uuid("translation_id"),
	translationConfidence: numeric("translation_confidence", { precision: 4, scale:  3 }),
	containsHighImpact: boolean("contains_high_impact").default(false).notNull(),
	highImpactFields: jsonb("high_impact_fields"),
	reviewStatus: text("review_status").default('not_required').notNull(),
	concernRaisedAt: timestamp("concern_raised_at", { withTimezone: true, mode: 'string' }),
	deliveredToOtherPartyAt: timestamp("delivered_to_other_party_at", { withTimezone: true, mode: 'string' }),
	sourceCallId: uuid("source_call_id"),
	sourceMessageId: uuid("source_message_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "thread_turns_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.originalLanguage],
			foreignColumns: [languages.code],
			name: "thread_turns_original_language_fkey"
		}),
	foreignKey({
			columns: [table.originalAudioMediaId],
			foreignColumns: [mediaAssets.id],
			name: "thread_turns_original_audio_media_id_fkey"
		}),
	foreignKey({
			columns: [table.translatedLanguage],
			foreignColumns: [languages.code],
			name: "thread_turns_translated_language_fkey"
		}),
	foreignKey({
			columns: [table.translationId],
			foreignColumns: [translations.id],
			name: "thread_turns_translation_id_fkey"
		}),
	foreignKey({
			columns: [table.sourceCallId],
			foreignColumns: [callAttempts.id],
			name: "thread_turns_source_call_id_fkey"
		}),
	foreignKey({
			columns: [table.sourceMessageId],
			foreignColumns: [messages.id],
			name: "thread_turns_source_message_id_fkey"
		}),
	unique("thread_turns_commission_id_seq_key").on(table.commissionId, table.seq),
	check("thread_turns_speaker_check", sql`speaker = ANY (ARRAY['buyer'::text, 'maker'::text, 'system_notice'::text])`),
	check("thread_turns_review_status_check", sql`review_status = ANY (ARRAY['not_required'::text, 'pending_human_review'::text, 'reviewed_ok'::text, 'reviewed_corrected'::text])`),
	check("thread_turns_check", sql`(original_text IS NOT NULL) OR (original_audio_media_id IS NOT NULL)`),
	check("thread_turns_translation_confidence_check", sql`(translation_confidence >= (0)::numeric) AND (translation_confidence <= (1)::numeric)`),
]);

export const proposals = pgTable("proposals", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionId: uuid("commission_id").notNull(),
	versionNo: integer("version_no").notNull(),
	status: text().default('draft').notNull(),
	draftedBy: text("drafted_by").notNull(),
	deliverableText: text("deliverable_text").notNull(),
	referencesUsed: jsonb("references_used").notNull(),
	materialsText: text("materials_text"),
	dimensionsText: text("dimensions_text"),
	choices: jsonb().notNull(),
	handmadeVariationText: text("handmade_variation_text").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	artworkPricePaise: bigint("artwork_price_paise", { mode: "number" }).notNull(),
	feeLines: jsonb("fee_lines").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	makerPayoutPaise: bigint("maker_payout_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	buyerTotalPaise: bigint("buyer_total_paise", { mode: "number" }).notNull(),
	makingDays: integer("making_days").notNull(),
	dispatchDays: integer("dispatch_days").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	advancePaise: bigint("advance_paise", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	balancePaise: bigint("balance_paise", { mode: "number" }).notNull(),
	revisionsIncluded: integer("revisions_included").notNull(),
	cancellationTerms: jsonb("cancellation_terms").notNull(),
	languageBuyer: text("language_buyer").notNull(),
	languageMaker: text("language_maker").notNull(),
	makerReadbackAt: timestamp("maker_readback_at", { withTimezone: true, mode: 'string' }),
	makerReadbackApprovalId: uuid("maker_readback_approval_id"),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("one_offered_proposal").using("btree", table.commissionId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['sent'::text, 'buyer_approved'::text]))`),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "proposals_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.languageBuyer],
			foreignColumns: [languages.code],
			name: "proposals_language_buyer_fkey"
		}),
	foreignKey({
			columns: [table.languageMaker],
			foreignColumns: [languages.code],
			name: "proposals_language_maker_fkey"
		}),
	foreignKey({
			columns: [table.makerReadbackApprovalId],
			foreignColumns: [approvals.id],
			name: "proposals_maker_readback_approval_id_fkey"
		}),
	unique("proposals_commission_id_version_no_key").on(table.commissionId, table.versionNo),
	check("proposals_version_no_check", sql`version_no > 0`),
	check("proposals_status_check", sql`status = ANY (ARRAY['draft'::text, 'ready_for_buyer'::text, 'sent'::text, 'buyer_approved'::text, 'both_approved'::text, 'superseded'::text, 'expired'::text])`),
	check("proposals_drafted_by_check", sql`drafted_by = ANY (ARRAY['maker'::text, 'ai_draft'::text, 'staff'::text])`),
	check("proposals_artwork_price_paise_check", sql`artwork_price_paise > 0`),
	check("proposals_check", sql`(maker_payout_paise >= 0) AND (maker_payout_paise <= artwork_price_paise)`),
	check("proposals_making_days_check", sql`making_days > 0`),
	check("proposals_dispatch_days_check", sql`dispatch_days > 0`),
	check("proposals_advance_paise_check", sql`advance_paise > 0`),
	check("proposals_balance_paise_check", sql`balance_paise >= 0`),
	check("proposals_revisions_included_check", sql`revisions_included >= 0`),
	check("proposals_check1", sql`((advance_paise + balance_paise) = buyer_total_paise) AND (buyer_total_paise = (artwork_price_paise + buyer_fees(fee_lines)))`),
	check("proposals_check2", sql`(status <> ALL (ARRAY['ready_for_buyer'::text, 'sent'::text, 'buyer_approved'::text, 'both_approved'::text])) OR (maker_readback_at IS NOT NULL)`),
]);

export const proposalApprovals = pgTable("proposal_approvals", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	proposalId: uuid("proposal_id").notNull(),
	party: text().notNull(),
	approvalId: uuid("approval_id").notNull(),
	approvedAt: timestamp("approved_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.proposalId],
			foreignColumns: [proposals.id],
			name: "proposal_approvals_proposal_id_fkey"
		}),
	foreignKey({
			columns: [table.approvalId],
			foreignColumns: [approvals.id],
			name: "proposal_approvals_approval_id_fkey"
		}),
	unique("proposal_approvals_proposal_id_party_key").on(table.proposalId, table.party),
	unique("proposal_approvals_approval_id_key").on(table.approvalId),
	check("proposal_approvals_party_check", sql`party = ANY (ARRAY['buyer'::text, 'maker'::text])`),
]);

export const milestones = pgTable("milestones", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionId: uuid("commission_id").notNull(),
	kind: text().notNull(),
	shownToBuyer: boolean("shown_to_buyer").default(false).notNull(),
	makerApprovedStage: boolean("maker_approved_stage").default(false).notNull(),
	mediaId: uuid("media_id"),
	note: text(),
	recordedByType: text("recorded_by_type").notNull(),
	recordedById: uuid("recorded_by_id"),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "milestones_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.mediaId],
			foreignColumns: [mediaAssets.id],
			name: "milestones_media_id_fkey"
		}),
	check("milestones_kind_check", sql`kind = ANY (ARRAY['advance_paid'::text, 'materials_bought'::text, 'started'::text, 'progress_update'::text, 'ready'::text, 'dispatched'::text, 'delivered'::text])`),
	check("milestones_check", sql`(kind <> 'progress_update'::text) OR (NOT shown_to_buyer) OR maker_approved_stage`),
]);

export const visualBriefDeliveries = pgTable("visual_brief_deliveries", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commissionId: uuid("commission_id").notNull(),
	briefId: uuid("brief_id").notNull(),
	status: text().default('awaiting_fee').notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	feePaise: bigint("fee_paise", { mode: "number" }).notNull(),
	feeDisclosureId: uuid("fee_disclosure_id").notNull(),
	buyerApprovedImagesAt: timestamp("buyer_approved_images_at", { withTimezone: true, mode: 'string' }).notNull(),
	paymentId: uuid("payment_id"),
	assignedCoordinatorId: uuid("assigned_coordinator_id"),
	taskId: uuid("task_id"),
	preparedAt: timestamp("prepared_at", { withTimezone: true, mode: 'string' }),
	deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: 'string' }),
	deliveredBy: uuid("delivered_by"),
	deliveryEvidenceMediaId: uuid("delivery_evidence_media_id"),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	reviewedNote: text("reviewed_note"),
	failureReason: text("failure_reason"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.feeDisclosureId],
			foreignColumns: [feeDisclosures.id],
			name: "visual_brief_deliveries_fee_disclosure_id_fkey"
		}),
	foreignKey({
			columns: [table.paymentId],
			foreignColumns: [payments.id],
			name: "visual_brief_deliveries_payment_id_fkey"
		}),
	foreignKey({
			columns: [table.assignedCoordinatorId],
			foreignColumns: [users.id],
			name: "visual_brief_deliveries_assigned_coordinator_id_fkey"
		}),
	foreignKey({
			columns: [table.deliveredBy],
			foreignColumns: [users.id],
			name: "visual_brief_deliveries_delivered_by_fkey"
		}),
	foreignKey({
			columns: [table.deliveryEvidenceMediaId],
			foreignColumns: [mediaAssets.id],
			name: "visual_brief_deliveries_delivery_evidence_media_id_fkey"
		}),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "visual_brief_deliveries_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.briefId],
			foreignColumns: [commissionBriefs.id],
			name: "visual_brief_deliveries_brief_id_fkey"
		}),
	foreignKey({
			columns: [table.taskId],
			foreignColumns: [tasks.id],
			name: "visual_brief_deliveries_task_id_fkey"
		}),
	unique("visual_brief_deliveries_commission_id_key").on(table.commissionId),
	check("visual_brief_deliveries_status_check", sql`status = ANY (ARRAY['awaiting_fee'::text, 'fee_paid'::text, 'prepared'::text, 'delivered'::text, 'reviewing'::text, 'reviewed_with_maker'::text, 'failed'::text, 'fee_refunded'::text])`),
	check("visual_brief_deliveries_fee_paise_check", sql`fee_paise >= 0`),
	check("visual_brief_deliveries_check", sql`(status <> 'delivered'::text) OR (num_nonnulls(delivered_at, delivered_by, delivery_evidence_media_id) = 3)`),
	check("visual_brief_deliveries_check1", sql`(status <> 'fee_refunded'::text) OR (delivered_at IS NULL)`),
]);

export const callAttempts = pgTable("call_attempts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	subjectType: text("subject_type").notNull(),
	subjectId: uuid("subject_id").notNull(),
	makerId: uuid("maker_id").notNull(),
	toPhoneE164: text("to_phone_e164").notNull(),
	language: text().notNull(),
	scriptRef: text("script_ref").notNull(),
	attemptNo: integer("attempt_no").notNull(),
	status: text().default('scheduled').notNull(),
	result: text(),
	resultPayload: jsonb("result_payload"),
	scheduledFor: timestamp("scheduled_for", { withTimezone: true, mode: 'string' }).notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }),
	endedAt: timestamp("ended_at", { withTimezone: true, mode: 'string' }),
	provider: text().notNull(),
	providerRef: text("provider_ref"),
	recordingMediaId: uuid("recording_media_id"),
	recordingConsent: boolean("recording_consent"),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	uniqueIndex("one_live_call").using("btree", table.subjectType.asc().nullsLast().op("text_ops"), table.subjectId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['ringing'::text, 'in_conversation'::text]))`),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "call_attempts_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "call_attempts_language_fkey"
		}),
	foreignKey({
			columns: [table.recordingMediaId],
			foreignColumns: [mediaAssets.id],
			name: "call_attempts_recording_media_id_fkey"
		}),
	unique("call_attempts_subject_type_subject_id_attempt_no_key").on(table.subjectType, table.subjectId, table.attemptNo),
	unique("call_attempts_provider_provider_ref_key").on(table.provider, table.providerRef),
	check("call_attempts_subject_type_check", sql`subject_type = ANY (ARRAY['availability_request'::text, 'order_mfy'::text, 'commission_turn'::text, 'proposal_readback'::text, 'proposal_approval'::text, 'visual_brief'::text, 'general'::text])`),
	check("call_attempts_attempt_no_check", sql`attempt_no > 0`),
	check("call_attempts_status_check", sql`status = ANY (ARRAY['scheduled'::text, 'ringing'::text, 'in_conversation'::text, 'done'::text, 'failed'::text, 'abandoned'::text])`),
	check("call_attempts_result_check", sql`result = ANY (ARRAY['accepted'::text, 'declined'::text, 'callback_requested'::text, 'question'::text, 'proposal_spoken'::text, 'keypad_approval'::text, 'voice_approval'::text, 'no_answer'::text, 'busy'::text])`),
	check("call_attempts_check", sql`(provider = 'simulated'::text) = is_simulated`),
	check("call_attempts_check1", sql`(recording_media_id IS NULL) OR (recording_consent IS TRUE)`),
]);

export const messages = pgTable("messages", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	channel: text().notNull(),
	recipientType: text("recipient_type").notNull(),
	recipientId: uuid("recipient_id"),
	toAddress: text("to_address").notNull(),
	templateRef: text("template_ref").notNull(),
	language: text(),
	bodyRendered: text("body_rendered").notNull(),
	subjectType: text("subject_type"),
	subjectId: uuid("subject_id"),
	status: text().default('queued').notNull(),
	provider: text().notNull(),
	providerRef: text("provider_ref"),
	isSimulated: boolean("is_simulated").notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "messages_language_fkey"
		}),
	unique("messages_provider_provider_ref_key").on(table.provider, table.providerRef),
	check("messages_channel_check", sql`channel = ANY (ARRAY['email'::text, 'sms'::text, 'whatsapp'::text, 'in_app'::text])`),
	check("messages_recipient_type_check", sql`recipient_type = ANY (ARRAY['user'::text, 'maker'::text, 'trusted_contact'::text])`),
	check("messages_status_check", sql`status = ANY (ARRAY['queued'::text, 'sent'::text, 'delivered'::text, 'failed'::text])`),
	check("messages_check", sql`(provider = 'simulated'::text) = is_simulated`),
]);

export const translations = pgTable("translations", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	sourceLanguage: text("source_language").notNull(),
	targetLanguage: text("target_language").notNull(),
	sourceText: text("source_text").notNull(),
	translatedText: text("translated_text").notNull(),
	confidence: numeric({ precision: 4, scale:  3 }),
	domainHints: jsonb("domain_hints"),
	provider: text().notNull(),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.sourceLanguage],
			foreignColumns: [languages.code],
			name: "translations_source_language_fkey"
		}),
	foreignKey({
			columns: [table.targetLanguage],
			foreignColumns: [languages.code],
			name: "translations_target_language_fkey"
		}),
	check("translations_confidence_check", sql`(confidence >= (0)::numeric) AND (confidence <= (1)::numeric)`),
	check("translations_check", sql`(provider = 'simulated'::text) = is_simulated`),
]);

export const transcripts = pgTable("transcripts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	audioMediaId: uuid("audio_media_id").notNull(),
	language: text().notNull(),
	text: text().notNull(),
	confidence: numeric({ precision: 4, scale:  3 }),
	provider: text().notNull(),
	isSimulated: boolean("is_simulated").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.audioMediaId],
			foreignColumns: [mediaAssets.id],
			name: "transcripts_audio_media_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "transcripts_language_fkey"
		}),
	check("transcripts_confidence_check", sql`(confidence >= (0)::numeric) AND (confidence <= (1)::numeric)`),
	check("transcripts_check", sql`(provider = 'simulated'::text) = is_simulated`),
]);

export const cases = pgTable("cases", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	caseNo: text("case_no").notNull(),
	class: text().notNull(),
	severity: text().default('normal').notNull(),
	status: text().default('open').notNull(),
	originType: text("origin_type").notNull(),
	originId: uuid("origin_id").notNull(),
	openedByType: text("opened_by_type").notNull(),
	openedById: uuid("opened_by_id"),
	ownerId: uuid("owner_id"),
	areaId: uuid("area_id"),
	makerContactUser: uuid("maker_contact_user"),
	reason: text().notNull(),
	nextAction: text("next_action"),
	nextActionDueAt: timestamp("next_action_due_at", { withTimezone: true, mode: 'string' }),
	orderId: uuid("order_id"),
	commissionId: uuid("commission_id"),
	postId: uuid("post_id"),
	openedAt: timestamp("opened_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: 'string' }),
	resolution: text(),
	version: integer().default(1).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("case_area_status").using("btree", table.areaId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	index("case_owner_status").using("btree", table.ownerId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.ownerId],
			foreignColumns: [staffProfiles.userId],
			name: "cases_owner_id_fkey"
		}),
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "cases_area_id_fkey"
		}),
	foreignKey({
			columns: [table.makerContactUser],
			foreignColumns: [users.id],
			name: "cases_maker_contact_user_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "cases_order_id_fkey"
		}),
	foreignKey({
			columns: [table.commissionId],
			foreignColumns: [commissions.id],
			name: "cases_commission_id_fkey"
		}),
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "cases_post_id_fkey"
		}),
	unique("cases_case_no_key").on(table.caseNo),
	check("cases_class_check", sql`class = ANY (ARRAY['post_identity_dispute'::text, 'candidate_outreach'::text, 'maker_onboarding'::text, 'physical_brief'::text, 'availability_failure'::text, 'pickup_delivery'::text, 'damage'::text, 'payment_payout'::text, 'translation_commission'::text, 'general_enquiry'::text])`),
	check("cases_severity_check", sql`severity = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'urgent'::text])`),
	check("cases_status_check", sql`status = ANY (ARRAY['open'::text, 'assigned'::text, 'in_progress'::text, 'awaiting_user'::text, 'awaiting_local'::text, 'escalated'::text, 'resolved'::text, 'closed'::text])`),
	check("cases_check", sql`(status = 'open'::text) OR (owner_id IS NOT NULL)`),
	check("cases_check1", sql`(status <> ALL (ARRAY['resolved'::text, 'closed'::text])) OR (resolution IS NOT NULL)`),
]);

export const caseEvents = pgTable("case_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	caseId: uuid("case_id").notNull(),
	eventType: text("event_type").notNull(),
	fromOwner: uuid("from_owner"),
	toOwner: uuid("to_owner"),
	nextAction: text("next_action"),
	actorId: uuid("actor_id"),
	actorType: text("actor_type"),
	payload: jsonb(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "case_events_case_id_fkey"
		}),
	foreignKey({
			columns: [table.fromOwner],
			foreignColumns: [staffProfiles.userId],
			name: "case_events_from_owner_fkey"
		}),
	foreignKey({
			columns: [table.toOwner],
			foreignColumns: [staffProfiles.userId],
			name: "case_events_to_owner_fkey"
		}),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "case_events_actor_id_fkey"
		}),
	check("case_events_event_type_check", sql`event_type = ANY (ARRAY['opened'::text, 'assigned'::text, 'handoff'::text, 'escalated'::text, 'status_changed'::text, 'note_added'::text, 'user_update'::text, 'evidence_added'::text, 'resolved'::text, 'reopened'::text, 'closed'::text])`),
	check("case_events_check", sql`(event_type <> ALL (ARRAY['assigned'::text, 'handoff'::text, 'escalated'::text])) OR ((to_owner IS NOT NULL) AND (next_action IS NOT NULL))`),
]);

export const caseNotes = pgTable("case_notes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	caseId: uuid("case_id").notNull(),
	visibility: text().notNull(),
	body: text().notNull(),
	authorId: uuid("author_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.authorId],
			foreignColumns: [users.id],
			name: "case_notes_author_id_fkey"
		}),
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "case_notes_case_id_fkey"
		}),
	check("case_notes_visibility_check", sql`visibility = ANY (ARRAY['internal'::text, 'buyer_visible'::text])`),
]);

export const tasks = pgTable("tasks", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	caseId: uuid("case_id"),
	kind: text().notNull(),
	makerId: uuid("maker_id"),
	areaId: uuid("area_id").notNull(),
	assigneeId: uuid("assignee_id"),
	status: text().default('open').notNull(),
	dueAt: timestamp("due_at", { withTimezone: true, mode: 'string' }),
	attempts: integer().default(0).notNull(),
	lastFailureReason: text("last_failure_reason"),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: 'string' }),
	groupedVisitId: uuid("grouped_visit_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.caseId],
			foreignColumns: [cases.id],
			name: "tasks_case_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "tasks_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "tasks_area_id_fkey"
		}),
	foreignKey({
			columns: [table.assigneeId],
			foreignColumns: [users.id],
			name: "tasks_assignee_id_fkey"
		}),
	check("tasks_kind_check", sql`kind = ANY (ARRAY['maker_visit'::text, 'brief_delivery'::text, 'pickup'::text, 'callback'::text, 'physical_check'::text, 'other'::text])`),
	check("tasks_status_check", sql`status = ANY (ARRAY['open'::text, 'in_progress'::text, 'done'::text, 'failed_attempt'::text, 'cancelled'::text])`),
]);

export const notifications = pgTable("notifications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id"),
	makerId: uuid("maker_id"),
	kind: text().notNull(),
	title: text().notNull(),
	body: text().notNull(),
	link: text(),
	subjectType: text("subject_type"),
	subjectId: uuid("subject_id"),
	readAt: timestamp("read_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "notifications_user_id_fkey"
		}),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "notifications_maker_id_fkey"
		}),
	check("notifications_kind_check", sql`kind = ANY (ARRAY['request'::text, 'availability_confirmation'::text, 'mutual_agreement'::text, 'payment'::text, 'making'::text, 'dispatch'::text, 'help_update'::text, 'moderation'::text, 'system'::text])`),
	check("notifications_check", sql`(user_id IS NOT NULL) OR (maker_id IS NOT NULL)`),
]);

export const notificationPreferences = pgTable("notification_preferences", {
	userId: uuid("user_id").primaryKey().notNull(),
	emailEnabled: boolean("email_enabled"),
	inAppEnabled: boolean("in_app_enabled"),
	language: text(),
	quietStart: time("quiet_start"),
	quietEnd: time("quiet_end"),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "notification_preferences_user_id_fkey"
		}),
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "notification_preferences_language_fkey"
		}),
]);

export const metricEvents = pgTable("metric_events", {
	id: bigserial({ mode: "bigint" }).primaryKey().notNull(),
	kind: text().notNull(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	areaId: uuid("area_id"),
	makerId: uuid("maker_id"),
	subjectType: text("subject_type"),
	subjectId: uuid("subject_id"),
	value: numeric(),
	dims: jsonb(),
});

export const domainEventOutbox = pgTable("domain_event_outbox", {
	id: bigserial({ mode: "bigint" }).primaryKey().notNull(),
	eventType: text("event_type").notNull(),
	aggregateType: text("aggregate_type").notNull(),
	aggregateId: uuid("aggregate_id").notNull(),
	payload: jsonb().notNull(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	dispatchedAt: timestamp("dispatched_at", { withTimezone: true, mode: 'string' }),
	attempts: integer().default(0).notNull(),
	lastError: text("last_error"),
}, (table): PgTableExtraConfigValue[] => [
	index("outbox_undispatched").using("btree", table.id.asc().nullsLast().op("int8_ops")).where(sql`(dispatched_at IS NULL)`),
]);

export const processedDomainEvents = pgTable("processed_domain_events", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	eventId: bigint("event_id", { mode: "number" }).primaryKey().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.eventId],
			foreignColumns: [domainEventOutbox.id],
			name: "processed_domain_events_event_id_fkey"
		}),
]);

export const auditLog = pgTable("audit_log", {
	id: bigserial({ mode: "bigint" }).primaryKey().notNull(),
	occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	actorType: text("actor_type").notNull(),
	actorId: uuid("actor_id"),
	actorRole: text("actor_role"),
	tokenId: uuid("token_id"),
	ipHash: bytea("ip_hash"),
	uaHash: bytea("ua_hash"),
	action: text().notNull(),
	entityType: text("entity_type").notNull(),
	entityId: uuid("entity_id"),
	before: jsonb(),
	after: jsonb(),
	reason: text(),
	requestId: text("request_id"),
	isSimulated: boolean("is_simulated").default(false).notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("audit_entity").using("btree", table.entityType.asc().nullsLast().op("uuid_ops"), table.entityId.asc().nullsLast().op("text_ops"), table.occurredAt.asc().nullsLast().op("uuid_ops")),
	check("audit_log_actor_type_check", sql`actor_type = ANY (ARRAY['user'::text, 'maker_token'::text, 'trusted_contact'::text, 'staff'::text, 'system'::text, 'simulator'::text])`),
]);

export const studioInvites = pgTable("studio_invites", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	tokenHash: bytea("token_hash").notNull(),
	issuedBy: uuid("issued_by").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makers.id],
			name: "studio_invites_maker_id_fkey"
		}),
	foreignKey({
			columns: [table.issuedBy],
			foreignColumns: [staffProfiles.userId],
			name: "studio_invites_issued_by_fkey"
		}),
	unique("studio_invites_token_hash_key").on(table.tokenHash),
]);

export const studioSessions = pgTable("studio_sessions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	makerId: uuid("maker_id").notNull(),
	tokenHash: bytea("token_hash").notNull(),
	csrfSecretHash: bytea("csrf_secret_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	index("studio_session_maker").using("btree", table.makerId.asc().nullsLast().op("uuid_ops")).where(sql`(revoked_at IS NULL)`),
	foreignKey({
			columns: [table.makerId],
			foreignColumns: [makerCredentials.makerId],
			name: "studio_sessions_maker_id_fkey"
		}),
	unique("studio_sessions_token_hash_key").on(table.tokenHash),
]);

export const staffAreas = pgTable("staff_areas", {
	userId: uuid("user_id").notNull(),
	areaId: uuid("area_id").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [staffProfiles.userId],
			name: "staff_areas_user_id_fkey"
		}),
	foreignKey({
			columns: [table.areaId],
			foreignColumns: [areas.id],
			name: "staff_areas_area_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.areaId], name: "staff_areas_pkey"}),
]);

export const postSaves = pgTable("post_saves", {
	postId: uuid("post_id").notNull(),
	userId: uuid("user_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_saves_post_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "post_saves_user_id_fkey"
		}),
	primaryKey({ columns: [table.postId, table.userId], name: "post_saves_pkey"}),
]);

export const listingTaxonomy = pgTable("listing_taxonomy", {
	listingId: uuid("listing_id").notNull(),
	termId: uuid("term_id").notNull(),
	confirmedBy: uuid("confirmed_by").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_taxonomy_listing_id_fkey"
		}),
	foreignKey({
			columns: [table.termId],
			foreignColumns: [taxonomyTerms.id],
			name: "listing_taxonomy_term_id_fkey"
		}),
	foreignKey({
			columns: [table.confirmedBy],
			foreignColumns: [staffProfiles.userId],
			name: "listing_taxonomy_confirmed_by_fkey"
		}),
	primaryKey({ columns: [table.listingId, table.termId], name: "listing_taxonomy_pkey"}),
]);

export const orderTransitions = pgTable("order_transitions", {
	orderType: text("order_type").notNull(),
	fromStatus: text("from_status").notNull(),
	toStatus: text("to_status").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	primaryKey({ columns: [table.orderType, table.fromStatus, table.toStatus], name: "order_transitions_pkey"}),
]);

export const userPermissions = pgTable("user_permissions", {
	userId: uuid("user_id").notNull(),
	permissionCode: text("permission_code").notNull(),
	grantedBy: uuid("granted_by").notNull(),
	grantedAt: timestamp("granted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [staffProfiles.userId],
			name: "user_permissions_user_id_fkey"
		}),
	foreignKey({
			columns: [table.permissionCode],
			foreignColumns: [permissions.code],
			name: "user_permissions_permission_code_fkey"
		}),
	foreignKey({
			columns: [table.grantedBy],
			foreignColumns: [users.id],
			name: "user_permissions_granted_by_fkey"
		}),
	primaryKey({ columns: [table.userId, table.permissionCode], name: "user_permissions_pkey"}),
]);

export const postReactions = pgTable("post_reactions", {
	postId: uuid("post_id").notNull(),
	userId: uuid("user_id").notNull(),
	kind: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_reactions_post_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "post_reactions_user_id_fkey"
		}),
	primaryKey({ columns: [table.postId, table.userId, table.kind], name: "post_reactions_pkey"}),
	check("post_reactions_kind_check", sql`kind = 'like'::text`),
]);

export const candidatePostLinks = pgTable("candidate_post_links", {
	candidateId: uuid("candidate_id").notNull(),
	postId: uuid("post_id").notNull(),
	matchConfidence: numeric("match_confidence", { precision: 4, scale:  3 }).notNull(),
	matchBasis: text("match_basis").notNull(),
	linkedByType: text("linked_by_type").notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [candidateMakers.id],
			name: "candidate_post_links_candidate_id_fkey"
		}),
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "candidate_post_links_post_id_fkey"
		}),
	primaryKey({ columns: [table.candidateId, table.postId], name: "candidate_post_links_pkey"}),
	check("candidate_post_links_match_confidence_check", sql`(match_confidence >= (0)::numeric) AND (match_confidence <= (1)::numeric)`),
	check("candidate_post_links_linked_by_type_check", sql`linked_by_type = ANY (ARRAY['system'::text, 'staff'::text])`),
]);

export const pieceMedia = pgTable("piece_media", {
	pieceId: uuid("piece_id").notNull(),
	mediaId: uuid("media_id").notNull(),
	position: integer().notNull(),
	represents: text().notNull(),
	caption: text(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.pieceId],
			foreignColumns: [pieces.id],
			name: "piece_media_piece_id_fkey"
		}),
	foreignKey({
			columns: [table.mediaId],
			foreignColumns: [mediaAssets.id],
			name: "piece_media_media_id_fkey"
		}),
	primaryKey({ columns: [table.pieceId, table.mediaId], name: "piece_media_pkey"}),
	check("piece_media_represents_check", sql`represents = ANY (ARRAY['exact_piece'::text, 'example'::text, 'process'::text, 'maker'::text])`),
]);

export const postMedia = pgTable("post_media", {
	postId: uuid("post_id").notNull(),
	mediaId: uuid("media_id").notNull(),
	position: integer().notNull(),
	caption: text(),
	takenByContributor: boolean("taken_by_contributor").notNull(),
	credit: text(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.postId],
			foreignColumns: [posts.id],
			name: "post_media_post_id_fkey"
		}),
	foreignKey({
			columns: [table.mediaId],
			foreignColumns: [mediaAssets.id],
			name: "post_media_media_id_fkey"
		}),
	primaryKey({ columns: [table.postId, table.mediaId], name: "post_media_pkey"}),
]);

export const messageTemplates = pgTable("message_templates", {
	ref: text().notNull(),
	channel: text().notNull(),
	language: text().notNull(),
	subject: text(),
	body: text().notNull(),
	variables: text().array().default(sql`'{}'`).notNull(),
	status: text().default('active').notNull(),
}, (table): PgTableExtraConfigValue[] => [
	foreignKey({
			columns: [table.language],
			foreignColumns: [languages.code],
			name: "message_templates_language_fkey"
		}),
	primaryKey({ columns: [table.ref, table.language], name: "message_templates_pkey"}),
]);
export const makerPublic = pgView("maker_public", {	id: uuid(),
	displayName: text("display_name"),
	makerKind: text("maker_kind"),
	region: text(),
	storyStatus: text("story_status"),
	sellingStatus: text("selling_status"),
	acceptsCommissions: boolean("accepts_commissions"),
}).as(sql`SELECT m.id, m.display_name, m.maker_kind, a.name AS region, m.story_status, m.selling_status, m.accepts_commissions FROM makers m JOIN areas a ON a.id = m.area_id WHERE m.story_status = 'confirmed'::text AND active_maker_approval('maker_story'::text, m.id, NULL::integer, m.id)`);

export const postPublic = pgView("post_public", {	id: uuid(),
	title: text(),
	body: text(),
	languageCode: text("language_code"),
	craftId: uuid("craft_id"),
	makerCreditName: text("maker_credit_name"),
	linkedMakerId: uuid("linked_maker_id"),
	approxPlace: text("approx_place"),
	trustLabel: text("trust_label"),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	imageUrl: text("image_url"),
}).as(sql`SELECT id, title, body, language_code, craft_id, maker_credit_name, linked_maker_id, approx_place, trust_label, published_at, ( SELECT m.storage_key FROM post_media pm JOIN media_assets m ON m.id = pm.media_id AND m.visibility = 'public'::text WHERE pm.post_id = p.id ORDER BY pm."position" LIMIT 1) AS image_url FROM posts p WHERE status = 'published'::text AND (trust_label = 'community_story'::text OR active_maker_approval('maker_story'::text, linked_maker_id, NULL::integer, linked_maker_id))`);

export const listingDisplayState = pgView("listing_display_state", {	id: uuid(),
	displayState: text("display_state"),
}).as(sql`SELECT l.id, CASE WHEN l.status = 'sold'::text OR p.inventory_state = 'sold'::text THEN 'sold'::text WHEN l.status <> 'published'::text THEN 'unavailable'::text WHEN (EXISTS ( SELECT 1 FROM reservations r WHERE r.piece_id = p.id AND r.status = 'active'::text AND r.expires_at > now())) OR (EXISTS ( SELECT 1 FROM availability_requests a WHERE a.piece_id = p.id AND (a.status = 'awaiting_response'::text AND a.response_due_at > now() OR a.status = 'available_awaiting_payment'::text AND a.payment_due_at > now()))) THEN 'temporarily_pending'::text ELSE 'available'::text END AS display_state FROM listings l JOIN pieces p ON p.id = l.piece_id`);

export const listingPublic = pgView("listing_public", {	id: uuid(),
	title: text(),
	description: text(),
	listingType: text("listing_type"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	pricePaise: bigint("price_paise", { mode: "number" }),
	makerId: uuid("maker_id"),
	makerName: text("maker_name"),
	region: text(),
	displayState: text("display_state"),
	custodyStatement: text("custody_statement"),
	termsId: uuid("terms_id"),
	imageUrl: text("image_url"),
}).as(sql`SELECT l.id, t.title, t.description, l.listing_type, t.price_paise, m.id AS maker_id, m.display_name AS maker_name, a.name AS region, d.display_state, t.custody_statement, t.id AS terms_id, ( SELECT ma.storage_key FROM piece_media pm JOIN media_assets ma ON ma.id = pm.media_id AND ma.visibility = 'public'::text WHERE pm.piece_id = l.piece_id ORDER BY pm."position" LIMIT 1) AS image_url FROM listings l JOIN listing_terms_versions t ON t.id = l.live_terms_version_id AND t.listing_id = l.id JOIN makers m ON m.id = l.maker_id JOIN areas a ON a.id = m.area_id JOIN listing_display_state d ON d.id = l.id WHERE (l.status = ANY (ARRAY['published'::text, 'sold'::text])) AND m.selling_status = 'official_partner'::text AND active_maker_approval('maker_selling'::text, m.id, NULL::integer, m.id) AND active_maker_approval('listing_terms'::text, t.id, t.version_no, m.id)`);

export const realLedgerEntries = pgView("real_ledger_entries", {	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }),
	entryGroupId: uuid("entry_group_id"),
	account: text(),
	direction: text(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountPaise: bigint("amount_paise", { mode: "number" }),
	paymentId: uuid("payment_id"),
	refundId: uuid("refund_id"),
	payoutId: uuid("payout_id"),
	orderId: uuid("order_id"),
	commissionId: uuid("commission_id"),
	memo: text(),
	isSimulated: boolean("is_simulated"),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
}).as(sql`SELECT id, entry_group_id, account, direction, amount_paise, payment_id, refund_id, payout_id, order_id, commission_id, memo, is_simulated, posted_at FROM ledger_entries WHERE NOT is_simulated`);
