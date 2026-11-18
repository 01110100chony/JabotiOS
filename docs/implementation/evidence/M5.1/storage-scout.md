# M5.2 scout (read-only, not implementation authority)

Contracts: plan M5.2;03 T36 lines954+,T37 lines990+,Storage independente1557+,lock_stored_object1598+;02 E36/E37;Freeze Storage. No conflict identified; no provider activated.

Current Auth E2E uses real Supabase Auth but mirrors users/metadata into a separate PostgreSQL18 test DB54331. Storage policies must query metadata inside Supabase's own PostgreSQL17 DB. A separate isolated migrated Supabase test harness is required to prove Storage, without changing/interrupting unrelated advocacia54321/54322. M4's stopped TEMP project jabotios-m4-e2e-cd3d api55321/db55322/shadow55320 can be reused after adjusting fixture configuration; CLI/Docker require escalation. Do not log raw CLI status JSON (secrets).

T36 metadata: mandatory common mutable columns;tenant FK uploader/replacement/retention;key/use/visibility/uploader immutable. PENDING→READY/REJECTED/DELETED; READY/REJECTED→DELETED only retention. READY requires0<actual_bytes≤reserved_bytes,MIME/checksum/ready_at;seal bytes. T37 exact quote link is append-only and unique per object, created with reservation before upload. No future attachment table scaffolds.

Storage objects policies need a separate narrow NOLOGIN/NOBYPASSRLS reader using ONLY auth.uid(), current membership, explicit metadata/link/visibility/state—not Drizzle GUC context. authenticated gets helper execution only. INSERT exact pending unexpired reservation/key/bucket/uploader;SELECT READY+explicit link+current role;UPDATE FALSE;ordinary DELETE FALSE. M5 quote O/M only; W awaits execution. Public signing later exact PDF/revision validation. Administrative inspection/generated upload/signing must resolve object IDs internally, never accept arbitrary key/bucket as authority.

Limits: reserve15min;download120s; signed upload≤300s;PDF15MiB/image12MiB;decode40MP/output2048px/10s;organization quota counts PENDING+READY under root lock. Current supabase/config.toml caps10MiB and db.migrations disabled; adjust real fixture/config for contractual15MiB.

Provider finding: native createSignedUploadUrl fixes2h with no SDK TTL, incompatible with≤300s ([official reference](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)); use authenticated user JWT upload under reservation policy or reviewed exact-object wrapper. Download signing supports120s. [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) requires INSERT for upload and SELECT+UPDATE for upsert; disallow overwrite/upsert.

Sharp0.35.4 already transitive through pinned Next; promote exact direct dependency only when actual decode/resize consumes it, recording maintenance/use. Bound pixels, static JPEG/PNG/WebP, timeout,strip metadata. PDF requires actual structural parser plus deterministic controlled template generation; magic bytes alone insufficient. Scout did not choose/install PDF library; evaluate maintained primary upstream and version before adding.

Proof needed: real JWT Storage operations for each INSERT/SELECT/UPDATE/DELETE, A/B, membership/expiry/role/link, READY overwrite/upsert denial, quota2connections, cross-tenant/unique link, MIME/decode/oversize/truncatedPDF/timeout, exact hash deterministic snapshot PDF, no partial audit/receipt on rollback. No M5.2 gate executed yet.
