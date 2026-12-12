import {
  boolean,
  index,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { authUser } from "./auth.js";
import { projects } from "./research.js";

export const collaborationSchema = pgSchema("collaboration");

export const rolePermissions = collaborationSchema.table(
  "role_permissions",
  {
    role: text("role").notNull(),
    permissionKey: text("permission_key").notNull(),
    allowed: boolean("allowed").notNull(),
  },
  (table) => [primaryKey({ columns: [table.role, table.permissionKey] })],
);

export const projectMemberships = collaborationSchema.table(
  "project_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    status: text("status").default("active").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    invitedBy: text("invited_by").references(() => authUser.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("project_memberships_proj_user_uidx").on(table.projectId, table.userId),
    uniqueIndex("project_memberships_single_active_owner_uidx")
      .on(table.projectId)
      .where(sql`${table.role} = 'owner' AND ${table.status} = 'active'`),
    index("project_memberships_user_idx").on(table.userId, table.status),
  ],
);

export const projectMemberPermissionOverrides = collaborationSchema.table(
  "project_member_permission_overrides",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => projectMemberships.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key").notNull(),
    effect: text("effect").notNull(),
    grantedBy: text("granted_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("pmpo_membership_perm_uidx").on(table.membershipId, table.permissionKey),
    index("pmpo_project_idx").on(table.projectId),
  ],
);

export const projectAccessRequests = collaborationSchema.table(
  "project_access_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    requesterUserId: text("requester_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    message: text("message"),
    status: text("status").default("pending").notNull(),
    assignedRole: text("assigned_role"),
    decisionNote: text("decision_note"),
    decidedBy: text("decided_by").references(() => authUser.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("access_requests_proj_status_idx").on(table.projectId, table.status),
    index("access_requests_requester_idx").on(table.requesterUserId),
  ],
);

export const projectInvitations = collaborationSchema.table(
  "project_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    invitedEmail: text("invited_email").notNull(),
    invitedUserId: text("invited_user_id").references(() => authUser.id, { onDelete: "set null" }),
    invitedRole: text("invited_role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    status: text("status").default("pending").notNull(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("project_invitations_proj_idx").on(table.projectId, table.status)],
);

export const notifications = collaborationSchema.table(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recipientUserId: text("recipient_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().default({}).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("notifications_recipient_idx").on(table.recipientUserId, table.createdAt)],
);
