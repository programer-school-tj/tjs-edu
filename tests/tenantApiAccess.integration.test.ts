import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { SignJWT } from "jose";
import superjson from "superjson";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test("institution directors cannot read another institution data or create its staff records", {
  skip: !databaseUrl ? "Set TEST_DATABASE_URL or DATABASE_URL to run API integration tests" : false,
}, async () => {
  process.env.DATABASE_URL = databaseUrl!;
  const sql = postgres(databaseUrl!, { max: 1, prepare: false });
  const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET;
  assert.ok(secret && secret.length >= 32, "SESSION_SECRET must contain at least 32 characters");

  const suffix = randomUUID();
  let userId: number | undefined;
  let institutionA: string | undefined;
  let institutionB: string | undefined;
  let institutionPending: string | undefined;
  const sessionId = randomUUID();

  try {
    const [user] = await sql`
      INSERT INTO users (email, display_name, role)
      VALUES (${`tenant-api-${suffix}@example.test`}, 'Tenant API Test', 'user')
      RETURNING id
    `;
    userId = Number(user.id);

    const [schoolA] = await sql`
      INSERT INTO institutions (name, institution_type, region, director_name, created_by, status)
      VALUES (${`Tenant API A ${suffix}`}, 'school', 'Khatlon', 'Director A', ${userId!}, 'approved')
      RETURNING id
    `;
    institutionA = schoolA.id;

    const [schoolB] = await sql`
      INSERT INTO institutions (name, institution_type, region, director_name, created_by, status)
      VALUES (${`Tenant API B ${suffix}`}, 'school', 'Khatlon', 'Director B', ${userId!}, 'approved')
      RETURNING id
    `;
    institutionB = schoolB.id;

    const [pendingSchool] = await sql`
      INSERT INTO institutions (name, institution_type, region, director_name, created_by, status)
      VALUES (${`Tenant API Pending ${suffix}`}, 'school', 'Khatlon', 'Director Pending', ${userId!}, 'pending')
      RETURNING id
    `;
    institutionPending = pendingSchool.id;

    await sql`
      INSERT INTO institution_memberships (institution_id, user_id, role, is_active)
      VALUES (${institutionA!}, ${userId!}, 'director', true)
    `;
    await sql`
      INSERT INTO institution_memberships (institution_id, user_id, role, is_active)
      VALUES (${institutionPending!}, ${userId!}, 'director', true)
    `;
    await sql`
      INSERT INTO sessions (id, user_id, expires_at)
      VALUES (${sessionId}, ${userId!}, now() + interval '10 minutes')
    `;

    const token = await new SignJWT({
      id: sessionId,
      createdAt: Date.now(),
      lastAccessed: Date.now(),
    }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(secret));

    const readEndpoints = [
      ["staff", (await import("../endpoints/staff/list_GET")).handle],
      ["classes", (await import("../endpoints/classes/list_GET")).handle],
      ["students", (await import("../endpoints/students/list_GET")).handle],
      ["tariffs", (await import("../endpoints/tariffs/list_GET")).handle],
      ["payroll", (await import("../endpoints/payroll/list_GET")).handle],
      ["timetable", (await import("../endpoints/timetable/list_GET")).handle],
    ] as const;

    for (const [name, handle] of readEndpoints) {
      const ownResponse = await handle(new Request(
        `http://localhost/_api/${name}/list?institutionId=${institutionA!}`,
        { headers: { cookie: `tjs_edu_session=${token}` } },
      ));
      assert.equal(ownResponse.status, 200, `director should read own institution's ${name}`);

      const foreignResponse = await handle(new Request(
        `http://localhost/_api/${name}/list?institutionId=${institutionB!}`,
        { headers: { cookie: `tjs_edu_session=${token}` } },
      ));
      assert.equal(foreignResponse.status, 403, `director must not read another institution's ${name}`);

      const pendingResponse = await handle(new Request(
        `http://localhost/_api/${name}/list?institutionId=${institutionPending!}`,
        { headers: { cookie: `tjs_edu_session=${token}` } },
      ));
      assert.equal(pendingResponse.status, 403, `pending institution must not expose ${name} data before approval`);
    }

    const { handle: listAttendance } = await import("../endpoints/attendance/list_GET");
    const attendanceClassId = randomUUID();
    for (const institutionId of [institutionA!, institutionB!, institutionPending!]) {
      const response = await listAttendance(new Request(
        `http://localhost/_api/attendance/list?institutionId=${institutionId}&classId=${attendanceClassId}&date=2026-11-19`,
        { headers: { cookie: `tjs_edu_session=${token}` } },
      ));
      assert.equal(
        response.status,
        institutionId === institutionA ? 200 : 403,
        "attendance API must enforce institution membership",
      );
    }

    const { handle: loadForm } = await import("../endpoints/forms/load_GET");
    for (const institutionId of [institutionA!, institutionB!]) {
      const response = await loadForm(new Request(
        `http://localhost/_api/forms/load?institutionId=${institutionId}&documentType=payroll&academicYear=2026-2027&periodKey=2026-11`,
        { headers: { cookie: `tjs_edu_session=${token}` } },
      ));
      assert.equal(
        response.status,
        institutionId === institutionA ? 200 : 403,
        "saved form API must enforce institution membership",
      );
    }

    const postForeign = async (name: string, handle: (request: Request) => Promise<Response>, payload: unknown) =>
      handle(new Request(`http://localhost/_api/${name}`, {
        method: "POST",
        headers: {
          cookie: `tjs_edu_session=${token}`,
          "content-type": "application/json",
          "X-Expected-User-ID": String(userId),
          "Idempotency-Key": randomUUID(),
        },
        body: superjson.stringify(payload),
      }));

    const writeCases: Array<[string, (request: Request) => Promise<Response>, unknown]> = [
      ["classes", (await import("../endpoints/classes/create_POST")).handle, {
        institutionId: institutionB!, grade: 5, section: "A", academicYear: "2026-2027",
      }],
      ["students", (await import("../endpoints/students/create_POST")).handle, {
        institutionId: institutionB!, classId: randomUUID(), fullName: "Unauthorized Student",
      }],
      ["tariffs", (await import("../endpoints/tariffs/create_POST")).handle, {
        institutionId: institutionB!, positionTitle: "Teacher", monthlyBase: 1000,
        effectiveFrom: "2026-09-01", academicYear: "2026-2027",
      }],
      ["payroll", (await import("../endpoints/payroll/create_POST")).handle, {
        institutionId: institutionB!, staffId: randomUUID(), payrollMonth: "2026-11",
        baseAmount: 1000,
      }],
      ["attendance", (await import("../endpoints/attendance/save_POST")).handle, {
        institutionId: institutionB!, classId: randomUUID(), date: "2026-11-19",
        records: [{ studentId: randomUUID(), status: "present" }],
      }],
      ["forms", (await import("../endpoints/forms/save_POST")).handle, {
        institutionId: institutionB!, documentType: "payroll", academicYear: "2026-2027",
        periodKey: "2026-11", cells: { A5: "test" },
      }],
      ["timetable", (await import("../endpoints/timetable/create_POST")).handle, {
        institutionId: institutionB!, classId: randomUUID(), staffId: randomUUID(),
        subject: "Informatics", weekday: 1, lessonNumber: 1, academicYear: "2026-2027",
      }],
    ];

    for (const [name, handle, payload] of writeCases) {
      const response = await postForeign(name, handle, payload);
      assert.equal(response.status, 403, `director must not create data in another institution's ${name}`);

      const pendingPayload = { ...(payload as Record<string, unknown>), institutionId: institutionPending! };
      const pendingWrite = await postForeign(name, handle, pendingPayload);
      assert.equal(pendingWrite.status, 403, `pending institution must not accept ${name} writes before approval`);
    }

    const { handle: createTariff } = await import("../endpoints/tariffs/create_POST");
    const tariffKey = `tariff-idempotency-${suffix}`;
    const tariffPayload = {
      institutionId: institutionA!,
      positionTitle: "Teacher",
      monthlyBase: 1000,
      effectiveFrom: "2026-09-01",
      academicYear: "2026-2027",
    };
    const createTariffRequest = () => createTariff(new Request("http://localhost/_api/tariffs/create", {
      method: "POST",
      headers: {
        cookie: `tjs_edu_session=${token}`,
        "content-type": "application/json",
        "X-Expected-User-ID": String(userId),
        "Idempotency-Key": tariffKey,
      },
      body: superjson.stringify(tariffPayload),
    }));
    const existingTariffKeys = await sql`SELECT idempotency_key FROM api_idempotency_keys WHERE scope = 'tariffs.create' AND user_id = ${userId!} AND idempotency_key = ${tariffKey}`;
    assert.equal(existingTariffKeys.length, 0, "tariff idempotency key must be new before the first request");
    const firstTariffResponse = await createTariffRequest();
    assert.equal(firstTariffResponse.status, 201, `first authorized tariff create should succeed: ${await firstTariffResponse.clone().text()}`);
    const retryTariffResponse = await createTariffRequest();
    assert.equal(retryTariffResponse.status, 201, "retry with the same idempotency key should replay success");
    const firstTariff = superjson.parse<{ tariff: { id: string } }>(await firstTariffResponse.text());
    const retriedTariff = superjson.parse<{ tariff?: { id: string } }>(await retryTariffResponse.text());
    assert.ok(retriedTariff?.tariff, `retry response must include the original tariff: ${JSON.stringify(retriedTariff)}`);
    assert.ok(firstTariff?.tariff, `first response must include the created tariff: ${JSON.stringify(firstTariff)}`);
    assert.equal(retriedTariff.tariff.id, firstTariff.tariff.id, "retry must return the original tariff, not create another");
    const changedPayloadResponse = await createTariff(new Request("http://localhost/_api/tariffs/create", {
      method: "POST",
      headers: {
        cookie: `tjs_edu_session=${token}`,
        "content-type": "application/json",
        "X-Expected-User-ID": String(userId),
        "Idempotency-Key": tariffKey,
      },
      body: superjson.stringify({ ...tariffPayload, monthlyBase: 1001 }),
    }));
    assert.equal(changedPayloadResponse.status, 409, "reusing an idempotency key with a changed payload must be rejected");

    const switchedAccountResponse = await createTariff(new Request("http://localhost/_api/tariffs/create", {
      method: "POST",
      headers: {
        cookie: `tjs_edu_session=${token}`,
        "content-type": "application/json",
        "X-Expected-User-ID": String(userId! + 10000),
        "Idempotency-Key": `tariff-account-switch-${suffix}`,
      },
      body: superjson.stringify(tariffPayload),
    }));
    assert.equal(switchedAccountResponse.status, 409, "offline retry must not run after the authenticated account changes");

    const [tariffCount] = await sql`SELECT count(*)::int AS total FROM institution_tariffs WHERE institution_id = ${institutionA!}`;
    assert.equal(Number(tariffCount.total), 1, "idempotent retry must create exactly one tariff row");

    const { handle: saveForm } = await import("../endpoints/forms/save_POST");
    const formKey = `form-idempotency-${suffix}`;
    const formPayload = {
      institutionId: institutionA!,
      documentType: "payroll",
      academicYear: "2026-2027",
      periodKey: "2026-11",
      templateVersion: "test-v1",
      cells: { A5: "Employee A", B5: "1000" },
    };
    const saveFormRequest = (payload = formPayload) => saveForm(new Request("http://localhost/_api/forms/save", {
      method: "POST",
      headers: {
        cookie: `tjs_edu_session=${token}`,
        "content-type": "application/json",
        "X-Expected-User-ID": String(userId),
        "Idempotency-Key": formKey,
      },
      body: superjson.stringify(payload),
    }));
    const firstFormResponse = await saveFormRequest();
    assert.equal(firstFormResponse.status, 200, `first authorized form save should succeed: ${await firstFormResponse.clone().text()}`);
    const retryFormResponse = await saveFormRequest();
    assert.equal(retryFormResponse.status, 200, "form save retry with the same idempotency key should replay success");
    const firstForm = superjson.parse<{ document: { id: string } }>(await firstFormResponse.text());
    const retriedForm = superjson.parse<{ document: { id: string } }>(await retryFormResponse.text());
    assert.equal(retriedForm.document.id, firstForm.document.id, "form retry must return the original document, not perform a second write");
    const formIdempotencyKeys = await sql`SELECT idempotency_key FROM api_idempotency_keys WHERE scope = 'forms.save' AND user_id = ${userId!} AND idempotency_key = ${formKey}`;
    assert.equal(formIdempotencyKeys.length, 1, "form retry must retain exactly one idempotency record");
    const changedFormResponse = await saveFormRequest({ ...formPayload, cells: { A5: "Different employee" } });
    assert.equal(changedFormResponse.status, 409, "reusing a form idempotency key with changed cells must be rejected");

    const { handle: createStaff } = await import("../endpoints/staff/create_POST");

    const createResponse = await createStaff(new Request("http://localhost/_api/staff/create", {
      method: "POST",
      headers: {
        cookie: `tjs_edu_session=${token}`,
        "content-type": "application/json",
      },
      body: superjson.stringify({
        institutionId: institutionB!,
        fullName: "Unauthorized Test Employee",
        positionTitle: "Teacher",
        employmentType: "teacher",
      }),
    }));
    assert.equal(createResponse.status, 403, "director must not create staff in another institution");

    const pendingStaffResponse = await createStaff(new Request("http://localhost/_api/staff/create", {
      method: "POST",
      headers: { cookie: `tjs_edu_session=${token}`, "content-type": "application/json" },
      body: superjson.stringify({
        institutionId: institutionPending!,
        fullName: "Pending Institution Employee",
        positionTitle: "Teacher",
        employmentType: "teacher",
      }),
    }));
    assert.equal(pendingStaffResponse.status, 403, "pending institution must not create staff before approval");
  } finally {
    if (sessionId) await sql`DELETE FROM sessions WHERE id = ${sessionId}`.catch(() => undefined);
    if (institutionA) await sql`DELETE FROM institutions WHERE id = ${institutionA!}`.catch(() => undefined);
    if (institutionB) await sql`DELETE FROM institutions WHERE id = ${institutionB!}`.catch(() => undefined);
    if (institutionPending) await sql`DELETE FROM institutions WHERE id = ${institutionPending!}`.catch(() => undefined);
    if (userId) await sql`DELETE FROM users WHERE id = ${userId!}`.catch(() => undefined);
    await sql.end({ timeout: 5 });
  }
});
