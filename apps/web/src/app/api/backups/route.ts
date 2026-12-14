import { handler, ok } from "@/server/api";
import { createBackup, listBackups } from "@/server/backup";

export const dynamic = "force-dynamic";

export const GET = handler(() => ok({ backups: listBackups() }));

export const POST = handler(() => ok({ backup: createBackup("manual") }, { status: 201 }));
