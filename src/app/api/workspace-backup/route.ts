import { BackupError, preferencesSchema } from "@/lib/backup/archive";
import { MAX_BACKUP_BYTES } from "@/lib/backup/shared";
import { ensureBackupTables, exportWorkspace, previewWorkspace, recoveryDate, restoreWorkspace } from "@/lib/backup/storage";

const headers = { "Cache-Control": "no-store" };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers });

export async function POST(request: Request) {
  const action = request.headers.get("x-kompyle-backup");
  if (!action || request.headers.get("sec-fetch-site") === "cross-site") return reply({ error: "invalid" }, 400);
  if (Number(request.headers.get("content-length")) > MAX_BACKUP_BYTES + 2 * 1024 * 1024) {
    return reply({ error: "large" }, 413);
  }
  try {
    await ensureBackupTables();
    if (action === "status") return reply({ date: await recoveryDate() });
    const form = await request.formData().catch(() => null);
    if (!form) throw new BackupError("invalid");
    const options = form.get("preferences");
    if (typeof options !== "string" || options.length > 1024 * 1024) throw new BackupError("invalid");
    let data: unknown;
    try { data = JSON.parse(options); } catch { throw new BackupError("invalid"); }
    const prefs = preferencesSchema.safeParse(data);
    if (!prefs.success) throw new BackupError("invalid");
    if (action === "export") {
      const bytes = await exportWorkspace(prefs.data);
      return new Response(new Uint8Array(bytes), {
        headers: { ...headers, "Content-Type": "application/octet-stream", "Content-Disposition": "attachment; filename=workspace.kompyle" },
      });
    }
    const upload = form.get("archive");
    const previous = form.get("recovery") === "true";
    if (!previous && (!upload || typeof upload === "string")) throw new BackupError("invalid");
    const bytes = upload && typeof upload !== "string" ? Buffer.from(await upload.arrayBuffer()) : null;
    if (action === "preview") return reply(await previewWorkspace(bytes));
    const token = form.get("token");
    if (action !== "restore" || typeof token !== "string" || !token) throw new BackupError("invalid");
    return reply({ preferences: await restoreWorkspace(bytes, token, prefs.data) });
  } catch (error) {
    if (error instanceof BackupError) {
      return reply({ error: error.code }, error.code === "changed" ? 409 : error.code === "large" ? 413 : 400);
    }
    return reply({ error: "storage" }, 503);
  }
}
