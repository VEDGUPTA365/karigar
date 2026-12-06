import { relations } from "drizzle-orm/relations";
import { users, configParameters, configHistory, languages, staffProfiles, sessions, emailVerifications, passwordResets, areas, makers, candidateMakers, makerPrivate, makerPreferences, approvals, mediaAssets, makerTokens, delegations, approvalWithdrawals, messages, tokenUses, makerCredentials, payoutAccounts, crafts, craftSources, posts, postPrivateLeads, postComments, postInterests, postClaims, claimActions, reports, moderationItems, cases, moderationActions, contentTranslations, mergeSuggestions, outreachEvents, outreachScores, storePoints, pieces, listingTermsVersions, listings, optionGroups, optionValues, optionRules, capacitySlots, searchSynonyms, orderTermsSnapshots, orders, serviceablePincodes, reservations, availabilityRequests, callAttempts, custodyEvents, evidenceFiles, shipments, orderRevisions, feeDisclosures, payments, commissions, visualBriefDeliveries, paymentAttempts, payouts, refunds, ledgerEntries, proposals, commissionBriefs, briefImages, threadTurns, translations, proposalApprovals, milestones, tasks, transcripts, caseEvents, caseNotes, notifications, notificationPreferences, domainEventOutbox, processedDomainEvents, studioInvites, studioSessions, staffAreas, postSaves, listingTaxonomy, taxonomyTerms, userPermissions, permissions, postReactions, candidatePostLinks, pieceMedia, postMedia, messageTemplates } from "./schema";

export const configParametersRelations = relations(configParameters, ({one, many}) => ({
	user: one(users, {
		fields: [configParameters.updatedBy],
		references: [users.id]
	}),
	configHistories: many(configHistory),
}));

export const usersRelations = relations(users, ({one, many}) => ({
	configParameters: many(configParameters),
	configHistories: many(configHistory),
	language: one(languages, {
		fields: [users.preferredLanguage],
		references: [languages.code]
	}),
	staffProfiles_userId: many(staffProfiles, {
		relationName: "staffProfiles_userId_users_id"
	}),
	staffProfiles_createdBy: many(staffProfiles, {
		relationName: "staffProfiles_createdBy_users_id"
	}),
	sessions: many(sessions),
	emailVerifications: many(emailVerifications),
	passwordResets: many(passwordResets),
	makers_assignedCoordinatorId: many(makers, {
		relationName: "makers_assignedCoordinatorId_users_id"
	}),
	makers_createdBy: many(makers, {
		relationName: "makers_createdBy_users_id"
	}),
	approvals: many(approvals),
	makerCredentials: many(makerCredentials),
	payoutAccounts: many(payoutAccounts),
	crafts: many(crafts),
	craftSources: many(craftSources),
	candidateMakers: many(candidateMakers),
	posts: many(posts),
	postComments: many(postComments),
	postInterests: many(postInterests),
	postClaims_assignedTo: many(postClaims, {
		relationName: "postClaims_assignedTo_users_id"
	}),
	postClaims_verifiedBy: many(postClaims, {
		relationName: "postClaims_verifiedBy_users_id"
	}),
	reports: many(reports),
	moderationItems: many(moderationItems),
	contentTranslations_authorId: many(contentTranslations, {
		relationName: "contentTranslations_authorId_users_id"
	}),
	contentTranslations_reviewedBy: many(contentTranslations, {
		relationName: "contentTranslations_reviewedBy_users_id"
	}),
	listingTermsVersions: many(listingTermsVersions),
	orders: many(orders),
	availabilityRequests: many(availabilityRequests),
	custodyEvents: many(custodyEvents),
	evidenceFiles: many(evidenceFiles),
	payments: many(payments),
	commissions: many(commissions),
	visualBriefDeliveries_assignedCoordinatorId: many(visualBriefDeliveries, {
		relationName: "visualBriefDeliveries_assignedCoordinatorId_users_id"
	}),
	visualBriefDeliveries_deliveredBy: many(visualBriefDeliveries, {
		relationName: "visualBriefDeliveries_deliveredBy_users_id"
	}),
	cases: many(cases),
	caseEvents: many(caseEvents),
	caseNotes: many(caseNotes),
	tasks: many(tasks),
	notifications: many(notifications),
	notificationPreferences: many(notificationPreferences),
	postSaves: many(postSaves),
	userPermissions: many(userPermissions),
	postReactions: many(postReactions),
}));

export const configHistoryRelations = relations(configHistory, ({one}) => ({
	configParameter: one(configParameters, {
		fields: [configHistory.key],
		references: [configParameters.key]
	}),
	user: one(users, {
		fields: [configHistory.changedBy],
		references: [users.id]
	}),
}));

export const languagesRelations = relations(languages, ({many}) => ({
	users: many(users),
	makers: many(makers),
	approvals: many(approvals),
	crafts: many(crafts),
	posts: many(posts),
	claimActions: many(claimActions),
	contentTranslations: many(contentTranslations),
	pieces_titleLanguage: many(pieces, {
		relationName: "pieces_titleLanguage_languages_code"
	}),
	pieces_storyLanguage: many(pieces, {
		relationName: "pieces_storyLanguage_languages_code"
	}),
	listingTermsVersions: many(listingTermsVersions),
	searchSynonyms: many(searchSynonyms),
	orderTermsSnapshots: many(orderTermsSnapshots),
	feeDisclosures: many(feeDisclosures),
	commissionBriefs: many(commissionBriefs),
	threadTurns_originalLanguage: many(threadTurns, {
		relationName: "threadTurns_originalLanguage_languages_code"
	}),
	threadTurns_translatedLanguage: many(threadTurns, {
		relationName: "threadTurns_translatedLanguage_languages_code"
	}),
	proposals_languageBuyer: many(proposals, {
		relationName: "proposals_languageBuyer_languages_code"
	}),
	proposals_languageMaker: many(proposals, {
		relationName: "proposals_languageMaker_languages_code"
	}),
	callAttempts: many(callAttempts),
	messages: many(messages),
	translations_sourceLanguage: many(translations, {
		relationName: "translations_sourceLanguage_languages_code"
	}),
	translations_targetLanguage: many(translations, {
		relationName: "translations_targetLanguage_languages_code"
	}),
	transcripts: many(transcripts),
	notificationPreferences: many(notificationPreferences),
	messageTemplates: many(messageTemplates),
}));

export const staffProfilesRelations = relations(staffProfiles, ({one, many}) => ({
	user_userId: one(users, {
		fields: [staffProfiles.userId],
		references: [users.id],
		relationName: "staffProfiles_userId_users_id"
	}),
	user_createdBy: one(users, {
		fields: [staffProfiles.createdBy],
		references: [users.id],
		relationName: "staffProfiles_createdBy_users_id"
	}),
	approvals: many(approvals),
	moderationActions: many(moderationActions),
	mergeSuggestions: many(mergeSuggestions),
	outreachEvents: many(outreachEvents),
	refunds: many(refunds),
	cases: many(cases),
	caseEvents_fromOwner: many(caseEvents, {
		relationName: "caseEvents_fromOwner_staffProfiles_userId"
	}),
	caseEvents_toOwner: many(caseEvents, {
		relationName: "caseEvents_toOwner_staffProfiles_userId"
	}),
	studioInvites: many(studioInvites),
	staffAreas: many(staffAreas),
	listingTaxonomies: many(listingTaxonomy),
	userPermissions: many(userPermissions),
}));

export const sessionsRelations = relations(sessions, ({one}) => ({
	user: one(users, {
		fields: [sessions.userId],
		references: [users.id]
	}),
}));

export const emailVerificationsRelations = relations(emailVerifications, ({one}) => ({
	user: one(users, {
		fields: [emailVerifications.userId],
		references: [users.id]
	}),
}));

export const passwordResetsRelations = relations(passwordResets, ({one}) => ({
	user: one(users, {
		fields: [passwordResets.userId],
		references: [users.id]
	}),
}));

export const makersRelations = relations(makers, ({one, many}) => ({
	area: one(areas, {
		fields: [makers.areaId],
		references: [areas.id]
	}),
	user_assignedCoordinatorId: one(users, {
		fields: [makers.assignedCoordinatorId],
		references: [users.id],
		relationName: "makers_assignedCoordinatorId_users_id"
	}),
	language: one(languages, {
		fields: [makers.primaryLanguage],
		references: [languages.code]
	}),
	user_createdBy: one(users, {
		fields: [makers.createdBy],
		references: [users.id],
		relationName: "makers_createdBy_users_id"
	}),
	candidateMaker: one(candidateMakers, {
		fields: [makers.createdFromCandidateId],
		references: [candidateMakers.id],
		relationName: "makers_createdFromCandidateId_candidateMakers_id"
	}),
	makerPrivates: many(makerPrivate),
	makerPreferences: many(makerPreferences),
	approvals: many(approvals),
	delegations: many(delegations),
	makerTokens: many(makerTokens),
	makerCredentials: many(makerCredentials),
	payoutAccounts: many(payoutAccounts),
	candidateMakers: many(candidateMakers, {
		relationName: "candidateMakers_makerId_makers_id"
	}),
	posts: many(posts),
	postClaims: many(postClaims),
	pieces: many(pieces),
	listings: many(listings),
	capacitySlots: many(capacitySlots),
	orders: many(orders),
	availabilityRequests: many(availabilityRequests),
	payouts: many(payouts),
	commissions: many(commissions),
	callAttempts: many(callAttempts),
	tasks: many(tasks),
	notifications: many(notifications),
	studioInvites: many(studioInvites),
}));

export const areasRelations = relations(areas, ({many}) => ({
	makers: many(makers),
	candidateMakers: many(candidateMakers),
	posts: many(posts),
	storePoints: many(storePoints),
	cases: many(cases),
	tasks: many(tasks),
	staffAreas: many(staffAreas),
}));

export const candidateMakersRelations = relations(candidateMakers, ({one, many}) => ({
	makers: many(makers, {
		relationName: "makers_createdFromCandidateId_candidateMakers_id"
	}),
	area: one(areas, {
		fields: [candidateMakers.areaId],
		references: [areas.id]
	}),
	user: one(users, {
		fields: [candidateMakers.assignedTo],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [candidateMakers.makerId],
		references: [makers.id],
		relationName: "candidateMakers_makerId_makers_id"
	}),
	posts: many(posts),
	mergeSuggestions_candidateA: many(mergeSuggestions, {
		relationName: "mergeSuggestions_candidateA_candidateMakers_id"
	}),
	mergeSuggestions_candidateB: many(mergeSuggestions, {
		relationName: "mergeSuggestions_candidateB_candidateMakers_id"
	}),
	outreachEvents: many(outreachEvents),
	outreachScores: many(outreachScores),
	candidatePostLinks: many(candidatePostLinks),
}));

export const makerPrivateRelations = relations(makerPrivate, ({one}) => ({
	maker: one(makers, {
		fields: [makerPrivate.makerId],
		references: [makers.id]
	}),
}));

export const makerPreferencesRelations = relations(makerPreferences, ({one}) => ({
	maker: one(makers, {
		fields: [makerPreferences.makerId],
		references: [makers.id]
	}),
}));

export const approvalsRelations = relations(approvals, ({one, many}) => ({
	user: one(users, {
		fields: [approvals.actorUserId],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [approvals.makerId],
		references: [makers.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [approvals.assistingStaffId],
		references: [staffProfiles.userId]
	}),
	language: one(languages, {
		fields: [approvals.language],
		references: [languages.code]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [approvals.recordingRef],
		references: [mediaAssets.id]
	}),
	makerToken: one(makerTokens, {
		fields: [approvals.tokenId],
		references: [makerTokens.id]
	}),
	delegation: one(delegations, {
		fields: [approvals.delegationId],
		references: [delegations.id],
		relationName: "approvals_delegationId_delegations_id"
	}),
	approvalWithdrawals: many(approvalWithdrawals),
	delegations: many(delegations, {
		relationName: "delegations_grantedViaApprovalId_approvals_id"
	}),
	claimActions: many(claimActions),
	capacitySlots: many(capacitySlots),
	proposals: many(proposals),
	proposalApprovals: many(proposalApprovals),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({many}) => ({
	approvals: many(approvals),
	evidenceFiles: many(evidenceFiles),
	briefImages: many(briefImages),
	threadTurns: many(threadTurns),
	milestones: many(milestones),
	visualBriefDeliveries: many(visualBriefDeliveries),
	callAttempts: many(callAttempts),
	transcripts: many(transcripts),
	pieceMedias: many(pieceMedia),
	postMedias: many(postMedia),
}));

export const makerTokensRelations = relations(makerTokens, ({one, many}) => ({
	approvals: many(approvals),
	maker: one(makers, {
		fields: [makerTokens.makerId],
		references: [makers.id]
	}),
	delegation: one(delegations, {
		fields: [makerTokens.delegationId],
		references: [delegations.id]
	}),
	message: one(messages, {
		fields: [makerTokens.deliveryMessageId],
		references: [messages.id]
	}),
	tokenUses: many(tokenUses),
	availabilityRequests: many(availabilityRequests),
}));

export const delegationsRelations = relations(delegations, ({one, many}) => ({
	approvals: many(approvals, {
		relationName: "approvals_delegationId_delegations_id"
	}),
	maker: one(makers, {
		fields: [delegations.makerId],
		references: [makers.id]
	}),
	approval: one(approvals, {
		fields: [delegations.grantedViaApprovalId],
		references: [approvals.id],
		relationName: "delegations_grantedViaApprovalId_approvals_id"
	}),
	makerTokens: many(makerTokens),
}));

export const approvalWithdrawalsRelations = relations(approvalWithdrawals, ({one}) => ({
	approval: one(approvals, {
		fields: [approvalWithdrawals.approvalId],
		references: [approvals.id]
	}),
}));

export const messagesRelations = relations(messages, ({one, many}) => ({
	makerTokens: many(makerTokens),
	threadTurns: many(threadTurns),
	language: one(languages, {
		fields: [messages.language],
		references: [languages.code]
	}),
}));

export const tokenUsesRelations = relations(tokenUses, ({one}) => ({
	makerToken: one(makerTokens, {
		fields: [tokenUses.tokenId],
		references: [makerTokens.id]
	}),
}));

export const makerCredentialsRelations = relations(makerCredentials, ({one, many}) => ({
	maker: one(makers, {
		fields: [makerCredentials.makerId],
		references: [makers.id]
	}),
	user: one(users, {
		fields: [makerCredentials.invitedBy],
		references: [users.id]
	}),
	studioSessions: many(studioSessions),
}));

export const payoutAccountsRelations = relations(payoutAccounts, ({one, many}) => ({
	maker: one(makers, {
		fields: [payoutAccounts.makerId],
		references: [makers.id]
	}),
	user: one(users, {
		fields: [payoutAccounts.verifiedBy],
		references: [users.id]
	}),
	payouts: many(payouts),
}));

export const craftsRelations = relations(crafts, ({one, many}) => ({
	language: one(languages, {
		fields: [crafts.historyLanguage],
		references: [languages.code]
	}),
	user: one(users, {
		fields: [crafts.authoredBy],
		references: [users.id]
	}),
	craftSources: many(craftSources),
	posts: many(posts),
}));

export const craftSourcesRelations = relations(craftSources, ({one}) => ({
	craft: one(crafts, {
		fields: [craftSources.craftId],
		references: [crafts.id]
	}),
	user: one(users, {
		fields: [craftSources.addedBy],
		references: [users.id]
	}),
}));

export const postsRelations = relations(posts, ({one, many}) => ({
	user: one(users, {
		fields: [posts.contributorId],
		references: [users.id]
	}),
	language: one(languages, {
		fields: [posts.languageCode],
		references: [languages.code]
	}),
	craft: one(crafts, {
		fields: [posts.craftId],
		references: [crafts.id]
	}),
	candidateMaker: one(candidateMakers, {
		fields: [posts.candidateMakerId],
		references: [candidateMakers.id]
	}),
	maker: one(makers, {
		fields: [posts.linkedMakerId],
		references: [makers.id]
	}),
	area: one(areas, {
		fields: [posts.areaId],
		references: [areas.id]
	}),
	postPrivateLeads: many(postPrivateLeads),
	postComments: many(postComments),
	postInterests: many(postInterests),
	postClaims: many(postClaims),
	moderationActions: many(moderationActions),
	cases: many(cases),
	postSaves: many(postSaves),
	postReactions: many(postReactions),
	candidatePostLinks: many(candidatePostLinks),
	postMedias: many(postMedia),
}));

export const postPrivateLeadsRelations = relations(postPrivateLeads, ({one}) => ({
	post: one(posts, {
		fields: [postPrivateLeads.postId],
		references: [posts.id]
	}),
}));

export const postCommentsRelations = relations(postComments, ({one}) => ({
	post: one(posts, {
		fields: [postComments.postId],
		references: [posts.id]
	}),
	user: one(users, {
		fields: [postComments.authorId],
		references: [users.id]
	}),
}));

export const postInterestsRelations = relations(postInterests, ({one}) => ({
	post: one(posts, {
		fields: [postInterests.postId],
		references: [posts.id]
	}),
	user: one(users, {
		fields: [postInterests.userId],
		references: [users.id]
	}),
}));

export const postClaimsRelations = relations(postClaims, ({one, many}) => ({
	post: one(posts, {
		fields: [postClaims.postId],
		references: [posts.id]
	}),
	maker: one(makers, {
		fields: [postClaims.claimedMakerId],
		references: [makers.id]
	}),
	user_assignedTo: one(users, {
		fields: [postClaims.assignedTo],
		references: [users.id],
		relationName: "postClaims_assignedTo_users_id"
	}),
	user_verifiedBy: one(users, {
		fields: [postClaims.verifiedBy],
		references: [users.id],
		relationName: "postClaims_verifiedBy_users_id"
	}),
	claimActions: many(claimActions),
}));

export const claimActionsRelations = relations(claimActions, ({one}) => ({
	language: one(languages, {
		fields: [claimActions.languageCode],
		references: [languages.code]
	}),
	postClaim: one(postClaims, {
		fields: [claimActions.claimId],
		references: [postClaims.id]
	}),
	approval: one(approvals, {
		fields: [claimActions.approvalId],
		references: [approvals.id]
	}),
}));

export const reportsRelations = relations(reports, ({one, many}) => ({
	user: one(users, {
		fields: [reports.reporterUserId],
		references: [users.id]
	}),
	moderationItems: many(moderationItems),
}));

export const moderationItemsRelations = relations(moderationItems, ({one, many}) => ({
	report: one(reports, {
		fields: [moderationItems.reportId],
		references: [reports.id]
	}),
	user: one(users, {
		fields: [moderationItems.assignedTo],
		references: [users.id]
	}),
	case: one(cases, {
		fields: [moderationItems.caseId],
		references: [cases.id]
	}),
	moderationActions: many(moderationActions),
}));

export const casesRelations = relations(cases, ({one, many}) => ({
	moderationItems: many(moderationItems),
	evidenceFiles: many(evidenceFiles),
	refunds: many(refunds),
	staffProfile: one(staffProfiles, {
		fields: [cases.ownerId],
		references: [staffProfiles.userId]
	}),
	area: one(areas, {
		fields: [cases.areaId],
		references: [areas.id]
	}),
	user: one(users, {
		fields: [cases.makerContactUser],
		references: [users.id]
	}),
	order: one(orders, {
		fields: [cases.orderId],
		references: [orders.id]
	}),
	commission: one(commissions, {
		fields: [cases.commissionId],
		references: [commissions.id]
	}),
	post: one(posts, {
		fields: [cases.postId],
		references: [posts.id]
	}),
	caseEvents: many(caseEvents),
	caseNotes: many(caseNotes),
	tasks: many(tasks),
}));

export const moderationActionsRelations = relations(moderationActions, ({one}) => ({
	moderationItem: one(moderationItems, {
		fields: [moderationActions.itemId],
		references: [moderationItems.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [moderationActions.actorId],
		references: [staffProfiles.userId]
	}),
	post: one(posts, {
		fields: [moderationActions.mergeIntoPostId],
		references: [posts.id]
	}),
}));

export const contentTranslationsRelations = relations(contentTranslations, ({one}) => ({
	language: one(languages, {
		fields: [contentTranslations.languageCode],
		references: [languages.code]
	}),
	user_authorId: one(users, {
		fields: [contentTranslations.authorId],
		references: [users.id],
		relationName: "contentTranslations_authorId_users_id"
	}),
	user_reviewedBy: one(users, {
		fields: [contentTranslations.reviewedBy],
		references: [users.id],
		relationName: "contentTranslations_reviewedBy_users_id"
	}),
}));

export const mergeSuggestionsRelations = relations(mergeSuggestions, ({one}) => ({
	candidateMaker_candidateA: one(candidateMakers, {
		fields: [mergeSuggestions.candidateA],
		references: [candidateMakers.id],
		relationName: "mergeSuggestions_candidateA_candidateMakers_id"
	}),
	candidateMaker_candidateB: one(candidateMakers, {
		fields: [mergeSuggestions.candidateB],
		references: [candidateMakers.id],
		relationName: "mergeSuggestions_candidateB_candidateMakers_id"
	}),
	staffProfile: one(staffProfiles, {
		fields: [mergeSuggestions.resolvedBy],
		references: [staffProfiles.userId]
	}),
}));

export const outreachEventsRelations = relations(outreachEvents, ({one}) => ({
	candidateMaker: one(candidateMakers, {
		fields: [outreachEvents.candidateId],
		references: [candidateMakers.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [outreachEvents.actorId],
		references: [staffProfiles.userId]
	}),
}));

export const outreachScoresRelations = relations(outreachScores, ({one}) => ({
	candidateMaker: one(candidateMakers, {
		fields: [outreachScores.candidateId],
		references: [candidateMakers.id]
	}),
}));

export const storePointsRelations = relations(storePoints, ({one, many}) => ({
	area: one(areas, {
		fields: [storePoints.areaId],
		references: [areas.id]
	}),
	pieces: many(pieces),
	custodyEvents: many(custodyEvents),
}));

export const piecesRelations = relations(pieces, ({one, many}) => ({
	maker: one(makers, {
		fields: [pieces.makerId],
		references: [makers.id]
	}),
	language_titleLanguage: one(languages, {
		fields: [pieces.titleLanguage],
		references: [languages.code],
		relationName: "pieces_titleLanguage_languages_code"
	}),
	language_storyLanguage: one(languages, {
		fields: [pieces.storyLanguage],
		references: [languages.code],
		relationName: "pieces_storyLanguage_languages_code"
	}),
	storePoint: one(storePoints, {
		fields: [pieces.storePointId],
		references: [storePoints.id]
	}),
	listings: many(listings),
	orders: many(orders),
	reservations: many(reservations),
	availabilityRequests: many(availabilityRequests),
	custodyEvents: many(custodyEvents),
	pieceMedias: many(pieceMedia),
}));

export const listingsRelations = relations(listings, ({one, many}) => ({
	listingTermsVersion_liveTermsVersionId: one(listingTermsVersions, {
		fields: [listings.liveTermsVersionId],
		references: [listingTermsVersions.id],
		relationName: "listings_liveTermsVersionId_listingTermsVersions_id"
	}),
	listingTermsVersion_pendingTermsVersionId: one(listingTermsVersions, {
		fields: [listings.pendingTermsVersionId],
		references: [listingTermsVersions.id],
		relationName: "listings_pendingTermsVersionId_listingTermsVersions_id"
	}),
	piece: one(pieces, {
		fields: [listings.pieceId],
		references: [pieces.id]
	}),
	maker: one(makers, {
		fields: [listings.makerId],
		references: [makers.id]
	}),
	listingTermsVersions: many(listingTermsVersions, {
		relationName: "listingTermsVersions_listingId_listings_id"
	}),
	capacitySlots: many(capacitySlots),
	orders: many(orders),
	availabilityRequests: many(availabilityRequests),
	listingTaxonomies: many(listingTaxonomy),
}));

export const listingTermsVersionsRelations = relations(listingTermsVersions, ({one, many}) => ({
	listings_liveTermsVersionId: many(listings, {
		relationName: "listings_liveTermsVersionId_listingTermsVersions_id"
	}),
	listings_pendingTermsVersionId: many(listings, {
		relationName: "listings_pendingTermsVersionId_listingTermsVersions_id"
	}),
	listing: one(listings, {
		fields: [listingTermsVersions.listingId],
		references: [listings.id],
		relationName: "listingTermsVersions_listingId_listings_id"
	}),
	language: one(languages, {
		fields: [listingTermsVersions.bodyLanguage],
		references: [languages.code]
	}),
	user: one(users, {
		fields: [listingTermsVersions.createdBy],
		references: [users.id]
	}),
	optionGroups: many(optionGroups),
	orderTermsSnapshots: many(orderTermsSnapshots),
}));

export const optionGroupsRelations = relations(optionGroups, ({one, many}) => ({
	listingTermsVersion: one(listingTermsVersions, {
		fields: [optionGroups.setId],
		references: [listingTermsVersions.id]
	}),
	optionValues: many(optionValues),
}));

export const optionValuesRelations = relations(optionValues, ({one, many}) => ({
	optionGroup: one(optionGroups, {
		fields: [optionValues.groupId],
		references: [optionGroups.id]
	}),
	optionRules_valueAId: many(optionRules, {
		relationName: "optionRules_valueAId_optionValues_id"
	}),
	optionRules_valueBId: many(optionRules, {
		relationName: "optionRules_valueBId_optionValues_id"
	}),
}));

export const optionRulesRelations = relations(optionRules, ({one}) => ({
	optionValue_valueAId: one(optionValues, {
		fields: [optionRules.valueAId],
		references: [optionValues.id],
		relationName: "optionRules_valueAId_optionValues_id"
	}),
	optionValue_valueBId: one(optionValues, {
		fields: [optionRules.valueBId],
		references: [optionValues.id],
		relationName: "optionRules_valueBId_optionValues_id"
	}),
}));

export const capacitySlotsRelations = relations(capacitySlots, ({one}) => ({
	listing: one(listings, {
		fields: [capacitySlots.listingId],
		references: [listings.id]
	}),
	maker: one(makers, {
		fields: [capacitySlots.makerId],
		references: [makers.id]
	}),
	approval: one(approvals, {
		fields: [capacitySlots.committedByApprovalId],
		references: [approvals.id]
	}),
}));

export const searchSynonymsRelations = relations(searchSynonyms, ({one}) => ({
	language: one(languages, {
		fields: [searchSynonyms.languageCode],
		references: [languages.code]
	}),
}));

export const orderTermsSnapshotsRelations = relations(orderTermsSnapshots, ({one, many}) => ({
	listingTermsVersion: one(listingTermsVersions, {
		fields: [orderTermsSnapshots.listingTermsVersionId],
		references: [listingTermsVersions.id]
	}),
	language: one(languages, {
		fields: [orderTermsSnapshots.language],
		references: [languages.code]
	}),
	order: one(orders, {
		fields: [orderTermsSnapshots.orderId],
		references: [orders.id],
		relationName: "orderTermsSnapshots_orderId_orders_id"
	}),
	orders: many(orders, {
		relationName: "orders_termsSnapshotId_orderTermsSnapshots_id"
	}),
	orderRevisions_fromSnapshotId: many(orderRevisions, {
		relationName: "orderRevisions_fromSnapshotId_orderTermsSnapshots_id"
	}),
	orderRevisions_toSnapshotId: many(orderRevisions, {
		relationName: "orderRevisions_toSnapshotId_orderTermsSnapshots_id"
	}),
}));

export const ordersRelations = relations(orders, ({one, many}) => ({
	orderTermsSnapshots: many(orderTermsSnapshots, {
		relationName: "orderTermsSnapshots_orderId_orders_id"
	}),
	user: one(users, {
		fields: [orders.buyerId],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [orders.makerId],
		references: [makers.id]
	}),
	listing: one(listings, {
		fields: [orders.listingId],
		references: [listings.id]
	}),
	piece: one(pieces, {
		fields: [orders.pieceId],
		references: [pieces.id]
	}),
	orderTermsSnapshot: one(orderTermsSnapshots, {
		fields: [orders.termsSnapshotId],
		references: [orderTermsSnapshots.id],
		relationName: "orders_termsSnapshotId_orderTermsSnapshots_id"
	}),
	serviceablePincode: one(serviceablePincodes, {
		fields: [orders.shipPincode],
		references: [serviceablePincodes.pincode]
	}),
	reservations: many(reservations),
	availabilityRequests: many(availabilityRequests),
	custodyEvents: many(custodyEvents),
	shipments: many(shipments),
	orderRevisions: many(orderRevisions),
	payments: many(payments),
	payouts: many(payouts),
	ledgerEntries: many(ledgerEntries),
	cases: many(cases),
}));

export const serviceablePincodesRelations = relations(serviceablePincodes, ({many}) => ({
	orders: many(orders),
	commissions: many(commissions),
}));

export const reservationsRelations = relations(reservations, ({one}) => ({
	order: one(orders, {
		fields: [reservations.orderId],
		references: [orders.id]
	}),
	piece: one(pieces, {
		fields: [reservations.pieceId],
		references: [pieces.id]
	}),
}));

export const availabilityRequestsRelations = relations(availabilityRequests, ({one}) => ({
	order: one(orders, {
		fields: [availabilityRequests.orderId],
		references: [orders.id]
	}),
	listing: one(listings, {
		fields: [availabilityRequests.listingId],
		references: [listings.id]
	}),
	piece: one(pieces, {
		fields: [availabilityRequests.pieceId],
		references: [pieces.id]
	}),
	user: one(users, {
		fields: [availabilityRequests.buyerId],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [availabilityRequests.makerId],
		references: [makers.id]
	}),
	makerToken: one(makerTokens, {
		fields: [availabilityRequests.responseTokenId],
		references: [makerTokens.id]
	}),
	callAttempt: one(callAttempts, {
		fields: [availabilityRequests.responseCallId],
		references: [callAttempts.id]
	}),
}));

export const callAttemptsRelations = relations(callAttempts, ({one, many}) => ({
	availabilityRequests: many(availabilityRequests),
	threadTurns: many(threadTurns),
	maker: one(makers, {
		fields: [callAttempts.makerId],
		references: [makers.id]
	}),
	language: one(languages, {
		fields: [callAttempts.language],
		references: [languages.code]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [callAttempts.recordingMediaId],
		references: [mediaAssets.id]
	}),
}));

export const custodyEventsRelations = relations(custodyEvents, ({one, many}) => ({
	piece: one(pieces, {
		fields: [custodyEvents.pieceId],
		references: [pieces.id]
	}),
	order: one(orders, {
		fields: [custodyEvents.orderId],
		references: [orders.id]
	}),
	user: one(users, {
		fields: [custodyEvents.actorId],
		references: [users.id]
	}),
	storePoint: one(storePoints, {
		fields: [custodyEvents.storePointId],
		references: [storePoints.id]
	}),
	evidenceFiles: many(evidenceFiles),
}));

export const evidenceFilesRelations = relations(evidenceFiles, ({one}) => ({
	custodyEvent: one(custodyEvents, {
		fields: [evidenceFiles.custodyEventId],
		references: [custodyEvents.id]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [evidenceFiles.mediaId],
		references: [mediaAssets.id]
	}),
	user: one(users, {
		fields: [evidenceFiles.uploadedBy],
		references: [users.id]
	}),
	case: one(cases, {
		fields: [evidenceFiles.caseId],
		references: [cases.id]
	}),
}));

export const shipmentsRelations = relations(shipments, ({one}) => ({
	order: one(orders, {
		fields: [shipments.orderId],
		references: [orders.id]
	}),
}));

export const orderRevisionsRelations = relations(orderRevisions, ({one}) => ({
	order: one(orders, {
		fields: [orderRevisions.orderId],
		references: [orders.id]
	}),
	orderTermsSnapshot_fromSnapshotId: one(orderTermsSnapshots, {
		fields: [orderRevisions.fromSnapshotId],
		references: [orderTermsSnapshots.id],
		relationName: "orderRevisions_fromSnapshotId_orderTermsSnapshots_id"
	}),
	orderTermsSnapshot_toSnapshotId: one(orderTermsSnapshots, {
		fields: [orderRevisions.toSnapshotId],
		references: [orderTermsSnapshots.id],
		relationName: "orderRevisions_toSnapshotId_orderTermsSnapshots_id"
	}),
}));

export const feeDisclosuresRelations = relations(feeDisclosures, ({one, many}) => ({
	language: one(languages, {
		fields: [feeDisclosures.language],
		references: [languages.code]
	}),
	visualBriefDeliveries: many(visualBriefDeliveries),
}));

export const paymentsRelations = relations(payments, ({one, many}) => ({
	order: one(orders, {
		fields: [payments.orderId],
		references: [orders.id]
	}),
	user: one(users, {
		fields: [payments.payerId],
		references: [users.id]
	}),
	commission: one(commissions, {
		fields: [payments.commissionId],
		references: [commissions.id]
	}),
	visualBriefDelivery: one(visualBriefDeliveries, {
		fields: [payments.visualBriefId],
		references: [visualBriefDeliveries.id],
		relationName: "payments_visualBriefId_visualBriefDeliveries_id"
	}),
	paymentAttempts: many(paymentAttempts),
	refunds: many(refunds),
	ledgerEntries: many(ledgerEntries),
	visualBriefDeliveries: many(visualBriefDeliveries, {
		relationName: "visualBriefDeliveries_paymentId_payments_id"
	}),
}));

export const commissionsRelations = relations(commissions, ({one, many}) => ({
	payments: many(payments),
	payouts: many(payouts),
	ledgerEntries: many(ledgerEntries),
	user: one(users, {
		fields: [commissions.buyerId],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [commissions.makerId],
		references: [makers.id]
	}),
	serviceablePincode: one(serviceablePincodes, {
		fields: [commissions.shipPincode],
		references: [serviceablePincodes.pincode]
	}),
	proposal_currentProposalId: one(proposals, {
		fields: [commissions.currentProposalId],
		references: [proposals.id],
		relationName: "commissions_currentProposalId_proposals_id"
	}),
	proposal_agreedProposalId: one(proposals, {
		fields: [commissions.agreedProposalId],
		references: [proposals.id],
		relationName: "commissions_agreedProposalId_proposals_id"
	}),
	commissionBriefs: many(commissionBriefs),
	threadTurns: many(threadTurns),
	proposals: many(proposals, {
		relationName: "proposals_commissionId_commissions_id"
	}),
	milestones: many(milestones),
	visualBriefDeliveries: many(visualBriefDeliveries),
	cases: many(cases),
}));

export const visualBriefDeliveriesRelations = relations(visualBriefDeliveries, ({one, many}) => ({
	payments: many(payments, {
		relationName: "payments_visualBriefId_visualBriefDeliveries_id"
	}),
	feeDisclosure: one(feeDisclosures, {
		fields: [visualBriefDeliveries.feeDisclosureId],
		references: [feeDisclosures.id]
	}),
	payment: one(payments, {
		fields: [visualBriefDeliveries.paymentId],
		references: [payments.id],
		relationName: "visualBriefDeliveries_paymentId_payments_id"
	}),
	user_assignedCoordinatorId: one(users, {
		fields: [visualBriefDeliveries.assignedCoordinatorId],
		references: [users.id],
		relationName: "visualBriefDeliveries_assignedCoordinatorId_users_id"
	}),
	user_deliveredBy: one(users, {
		fields: [visualBriefDeliveries.deliveredBy],
		references: [users.id],
		relationName: "visualBriefDeliveries_deliveredBy_users_id"
	}),
	mediaAsset: one(mediaAssets, {
		fields: [visualBriefDeliveries.deliveryEvidenceMediaId],
		references: [mediaAssets.id]
	}),
	commission: one(commissions, {
		fields: [visualBriefDeliveries.commissionId],
		references: [commissions.id]
	}),
	commissionBrief: one(commissionBriefs, {
		fields: [visualBriefDeliveries.briefId],
		references: [commissionBriefs.id]
	}),
	task: one(tasks, {
		fields: [visualBriefDeliveries.taskId],
		references: [tasks.id]
	}),
}));

export const paymentAttemptsRelations = relations(paymentAttempts, ({one}) => ({
	payment: one(payments, {
		fields: [paymentAttempts.paymentId],
		references: [payments.id]
	}),
}));

export const payoutsRelations = relations(payouts, ({one, many}) => ({
	maker: one(makers, {
		fields: [payouts.makerId],
		references: [makers.id]
	}),
	payoutAccount: one(payoutAccounts, {
		fields: [payouts.payoutAccountId],
		references: [payoutAccounts.id]
	}),
	order: one(orders, {
		fields: [payouts.orderId],
		references: [orders.id]
	}),
	commission: one(commissions, {
		fields: [payouts.commissionId],
		references: [commissions.id]
	}),
	ledgerEntries: many(ledgerEntries),
}));

export const refundsRelations = relations(refunds, ({one, many}) => ({
	payment: one(payments, {
		fields: [refunds.paymentId],
		references: [payments.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [refunds.approvedBy],
		references: [staffProfiles.userId]
	}),
	case: one(cases, {
		fields: [refunds.caseId],
		references: [cases.id]
	}),
	ledgerEntries: many(ledgerEntries),
}));

export const ledgerEntriesRelations = relations(ledgerEntries, ({one}) => ({
	commission: one(commissions, {
		fields: [ledgerEntries.commissionId],
		references: [commissions.id]
	}),
	payment: one(payments, {
		fields: [ledgerEntries.paymentId],
		references: [payments.id]
	}),
	refund: one(refunds, {
		fields: [ledgerEntries.refundId],
		references: [refunds.id]
	}),
	payout: one(payouts, {
		fields: [ledgerEntries.payoutId],
		references: [payouts.id]
	}),
	order: one(orders, {
		fields: [ledgerEntries.orderId],
		references: [orders.id]
	}),
}));

export const proposalsRelations = relations(proposals, ({one, many}) => ({
	commissions_currentProposalId: many(commissions, {
		relationName: "commissions_currentProposalId_proposals_id"
	}),
	commissions_agreedProposalId: many(commissions, {
		relationName: "commissions_agreedProposalId_proposals_id"
	}),
	commission: one(commissions, {
		fields: [proposals.commissionId],
		references: [commissions.id],
		relationName: "proposals_commissionId_commissions_id"
	}),
	language_languageBuyer: one(languages, {
		fields: [proposals.languageBuyer],
		references: [languages.code],
		relationName: "proposals_languageBuyer_languages_code"
	}),
	language_languageMaker: one(languages, {
		fields: [proposals.languageMaker],
		references: [languages.code],
		relationName: "proposals_languageMaker_languages_code"
	}),
	approval: one(approvals, {
		fields: [proposals.makerReadbackApprovalId],
		references: [approvals.id]
	}),
	proposalApprovals: many(proposalApprovals),
}));

export const commissionBriefsRelations = relations(commissionBriefs, ({one, many}) => ({
	commission: one(commissions, {
		fields: [commissionBriefs.commissionId],
		references: [commissions.id]
	}),
	language: one(languages, {
		fields: [commissionBriefs.language],
		references: [languages.code]
	}),
	briefImages: many(briefImages),
	visualBriefDeliveries: many(visualBriefDeliveries),
}));

export const briefImagesRelations = relations(briefImages, ({one}) => ({
	commissionBrief: one(commissionBriefs, {
		fields: [briefImages.briefId],
		references: [commissionBriefs.id]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [briefImages.mediaId],
		references: [mediaAssets.id]
	}),
}));

export const threadTurnsRelations = relations(threadTurns, ({one}) => ({
	commission: one(commissions, {
		fields: [threadTurns.commissionId],
		references: [commissions.id]
	}),
	language_originalLanguage: one(languages, {
		fields: [threadTurns.originalLanguage],
		references: [languages.code],
		relationName: "threadTurns_originalLanguage_languages_code"
	}),
	mediaAsset: one(mediaAssets, {
		fields: [threadTurns.originalAudioMediaId],
		references: [mediaAssets.id]
	}),
	language_translatedLanguage: one(languages, {
		fields: [threadTurns.translatedLanguage],
		references: [languages.code],
		relationName: "threadTurns_translatedLanguage_languages_code"
	}),
	translation: one(translations, {
		fields: [threadTurns.translationId],
		references: [translations.id]
	}),
	callAttempt: one(callAttempts, {
		fields: [threadTurns.sourceCallId],
		references: [callAttempts.id]
	}),
	message: one(messages, {
		fields: [threadTurns.sourceMessageId],
		references: [messages.id]
	}),
}));

export const translationsRelations = relations(translations, ({one, many}) => ({
	threadTurns: many(threadTurns),
	language_sourceLanguage: one(languages, {
		fields: [translations.sourceLanguage],
		references: [languages.code],
		relationName: "translations_sourceLanguage_languages_code"
	}),
	language_targetLanguage: one(languages, {
		fields: [translations.targetLanguage],
		references: [languages.code],
		relationName: "translations_targetLanguage_languages_code"
	}),
}));

export const proposalApprovalsRelations = relations(proposalApprovals, ({one}) => ({
	proposal: one(proposals, {
		fields: [proposalApprovals.proposalId],
		references: [proposals.id]
	}),
	approval: one(approvals, {
		fields: [proposalApprovals.approvalId],
		references: [approvals.id]
	}),
}));

export const milestonesRelations = relations(milestones, ({one}) => ({
	commission: one(commissions, {
		fields: [milestones.commissionId],
		references: [commissions.id]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [milestones.mediaId],
		references: [mediaAssets.id]
	}),
}));

export const tasksRelations = relations(tasks, ({one, many}) => ({
	visualBriefDeliveries: many(visualBriefDeliveries),
	case: one(cases, {
		fields: [tasks.caseId],
		references: [cases.id]
	}),
	maker: one(makers, {
		fields: [tasks.makerId],
		references: [makers.id]
	}),
	area: one(areas, {
		fields: [tasks.areaId],
		references: [areas.id]
	}),
	user: one(users, {
		fields: [tasks.assigneeId],
		references: [users.id]
	}),
}));

export const transcriptsRelations = relations(transcripts, ({one}) => ({
	mediaAsset: one(mediaAssets, {
		fields: [transcripts.audioMediaId],
		references: [mediaAssets.id]
	}),
	language: one(languages, {
		fields: [transcripts.language],
		references: [languages.code]
	}),
}));

export const caseEventsRelations = relations(caseEvents, ({one}) => ({
	case: one(cases, {
		fields: [caseEvents.caseId],
		references: [cases.id]
	}),
	staffProfile_fromOwner: one(staffProfiles, {
		fields: [caseEvents.fromOwner],
		references: [staffProfiles.userId],
		relationName: "caseEvents_fromOwner_staffProfiles_userId"
	}),
	staffProfile_toOwner: one(staffProfiles, {
		fields: [caseEvents.toOwner],
		references: [staffProfiles.userId],
		relationName: "caseEvents_toOwner_staffProfiles_userId"
	}),
	user: one(users, {
		fields: [caseEvents.actorId],
		references: [users.id]
	}),
}));

export const caseNotesRelations = relations(caseNotes, ({one}) => ({
	user: one(users, {
		fields: [caseNotes.authorId],
		references: [users.id]
	}),
	case: one(cases, {
		fields: [caseNotes.caseId],
		references: [cases.id]
	}),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	user: one(users, {
		fields: [notifications.userId],
		references: [users.id]
	}),
	maker: one(makers, {
		fields: [notifications.makerId],
		references: [makers.id]
	}),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({one}) => ({
	user: one(users, {
		fields: [notificationPreferences.userId],
		references: [users.id]
	}),
	language: one(languages, {
		fields: [notificationPreferences.language],
		references: [languages.code]
	}),
}));

export const processedDomainEventsRelations = relations(processedDomainEvents, ({one}) => ({
	domainEventOutbox: one(domainEventOutbox, {
		fields: [processedDomainEvents.eventId],
		references: [domainEventOutbox.id]
	}),
}));

export const domainEventOutboxRelations = relations(domainEventOutbox, ({many}) => ({
	processedDomainEvents: many(processedDomainEvents),
}));

export const studioInvitesRelations = relations(studioInvites, ({one}) => ({
	maker: one(makers, {
		fields: [studioInvites.makerId],
		references: [makers.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [studioInvites.issuedBy],
		references: [staffProfiles.userId]
	}),
}));

export const studioSessionsRelations = relations(studioSessions, ({one}) => ({
	makerCredential: one(makerCredentials, {
		fields: [studioSessions.makerId],
		references: [makerCredentials.makerId]
	}),
}));

export const staffAreasRelations = relations(staffAreas, ({one}) => ({
	staffProfile: one(staffProfiles, {
		fields: [staffAreas.userId],
		references: [staffProfiles.userId]
	}),
	area: one(areas, {
		fields: [staffAreas.areaId],
		references: [areas.id]
	}),
}));

export const postSavesRelations = relations(postSaves, ({one}) => ({
	post: one(posts, {
		fields: [postSaves.postId],
		references: [posts.id]
	}),
	user: one(users, {
		fields: [postSaves.userId],
		references: [users.id]
	}),
}));

export const listingTaxonomyRelations = relations(listingTaxonomy, ({one}) => ({
	listing: one(listings, {
		fields: [listingTaxonomy.listingId],
		references: [listings.id]
	}),
	taxonomyTerm: one(taxonomyTerms, {
		fields: [listingTaxonomy.termId],
		references: [taxonomyTerms.id]
	}),
	staffProfile: one(staffProfiles, {
		fields: [listingTaxonomy.confirmedBy],
		references: [staffProfiles.userId]
	}),
}));

export const taxonomyTermsRelations = relations(taxonomyTerms, ({many}) => ({
	listingTaxonomies: many(listingTaxonomy),
}));

export const userPermissionsRelations = relations(userPermissions, ({one}) => ({
	staffProfile: one(staffProfiles, {
		fields: [userPermissions.userId],
		references: [staffProfiles.userId]
	}),
	permission: one(permissions, {
		fields: [userPermissions.permissionCode],
		references: [permissions.code]
	}),
	user: one(users, {
		fields: [userPermissions.grantedBy],
		references: [users.id]
	}),
}));

export const permissionsRelations = relations(permissions, ({many}) => ({
	userPermissions: many(userPermissions),
}));

export const postReactionsRelations = relations(postReactions, ({one}) => ({
	post: one(posts, {
		fields: [postReactions.postId],
		references: [posts.id]
	}),
	user: one(users, {
		fields: [postReactions.userId],
		references: [users.id]
	}),
}));

export const candidatePostLinksRelations = relations(candidatePostLinks, ({one}) => ({
	candidateMaker: one(candidateMakers, {
		fields: [candidatePostLinks.candidateId],
		references: [candidateMakers.id]
	}),
	post: one(posts, {
		fields: [candidatePostLinks.postId],
		references: [posts.id]
	}),
}));

export const pieceMediaRelations = relations(pieceMedia, ({one}) => ({
	piece: one(pieces, {
		fields: [pieceMedia.pieceId],
		references: [pieces.id]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [pieceMedia.mediaId],
		references: [mediaAssets.id]
	}),
}));

export const postMediaRelations = relations(postMedia, ({one}) => ({
	post: one(posts, {
		fields: [postMedia.postId],
		references: [posts.id]
	}),
	mediaAsset: one(mediaAssets, {
		fields: [postMedia.mediaId],
		references: [mediaAssets.id]
	}),
}));

export const messageTemplatesRelations = relations(messageTemplates, ({one}) => ({
	language: one(languages, {
		fields: [messageTemplates.language],
		references: [languages.code]
	}),
}));