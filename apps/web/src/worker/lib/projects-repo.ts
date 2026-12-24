import type { Project, ProjectSummary } from "../../shared/api";
import { checkDocument } from "./document";
import { badRequest, isRecord, stringArray } from "./http";
import { type ProjectRow, toProject, toProjectSummary } from "./rows";

export const PROJECT_URL_BASE = "https://thumbnails.jackpacklabs.com/projects/";

export interface ValidProjectFields {
  name?: string;
  document?: string;
  referenceIds?: string;
  /** Fixes editor-core applied (clamped values, dropped fields). */
  warnings: string[];
}

/** Validates untrusted project input; `requireAll` for create/replace. */
export function validateProjectFields(body: unknown, requireAll: boolean): ValidProjectFields {
  if (!isRecord(body)) throw badRequest("expected a JSON object");
  const out: ValidProjectFields = { warnings: [] };
  if (body.name !== undefined || requireAll) {
    if (typeof body.name !== "string" || !body.name.trim()) throw badRequest("name is required");
    out.name = body.name.trim().slice(0, 200);
  }
  if (body.document !== undefined || requireAll) {
    const check = checkDocument(body.document);
    if (!check.ok) throw badRequest("invalid document", check.error);
    out.document = JSON.stringify(check.document);
    out.warnings = check.warnings;
  }
  const refs = body.referenceIds ?? body.reference_ids;
  if (refs !== undefined) out.referenceIds = JSON.stringify(stringArray(refs, "referenceIds", 200, 100));
  return out;
}

const SUMMARY_COLUMNS = "id, name, reference_ids, preview_key, created_at, updated_at";

export async function listProjects(db: D1Database): Promise<ProjectSummary[]> {
  const { results } = await db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM projects ORDER BY updated_at DESC LIMIT 500`)
    .all<Omit<ProjectRow, "document">>();
  return results.map(toProjectSummary);
}

export async function getProjectRow(db: D1Database, id: string): Promise<ProjectRow | null> {
  return db.prepare("SELECT * FROM projects WHERE id = ?").bind(id).first<ProjectRow>();
}

export async function getProject(db: D1Database, id: string): Promise<Project | null> {
  const row = await getProjectRow(db, id);
  return row ? toProject(row) : null;
}

export async function createProject(db: D1Database, fields: ValidProjectFields): Promise<Project> {
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO projects (id, name, document, reference_ids) VALUES (?, ?, ?, ?)")
    .bind(id, fields.name ?? "Untitled", fields.document ?? "{}", fields.referenceIds ?? "[]")
    .run();
  const project = await getProject(db, id);
  if (!project) throw new Error("project insert failed");
  return project;
}

export async function updateProject(db: D1Database, id: string, fields: ValidProjectFields): Promise<Project | null> {
  const sets: string[] = ["updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"];
  const binds: unknown[] = [];
  if (fields.name !== undefined) (sets.push("name = ?"), binds.push(fields.name));
  if (fields.document !== undefined) (sets.push("document = ?"), binds.push(fields.document));
  if (fields.referenceIds !== undefined) (sets.push("reference_ids = ?"), binds.push(fields.referenceIds));
  const res = await db.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
  if (res.meta.changes === 0) return null;
  return getProject(db, id);
}

export async function deleteProject(env: Env, id: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT preview_key FROM projects WHERE id = ?").bind(id).first<{ preview_key: string | null }>();
  if (!row) return false;
  if (row.preview_key) await env.BUCKET.delete(row.preview_key);
  await env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(id).run();
  return true;
}
