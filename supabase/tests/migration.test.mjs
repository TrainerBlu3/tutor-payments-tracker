// Checks all migrations in an embedded Postgres (no Docker). Run: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

// Minimal Supabase stand-ins
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  insert into auth.users values ('${U1}'), ('${U2}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
`);
const dir = new URL('../migrations/', import.meta.url);
// ponytail: nightly_sync needs pg_cron, pg_net and Vault, which PGlite lacks; it is checked on the real project instead.
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql') && !f.includes('nightly_sync')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));

async function as(role, sub, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.role', '${role}', false), set_config('request.jwt.claim.sub', '${sub ?? ''}', false); set role ${role};`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
async function fails(re, ...args) {
  await assert.rejects(() => as(...args), re);
}
const members = ids => JSON.stringify(ids.map(id => ({ user_id: id, name: `S${id}`, role: 'Student' })));
const snap = (role, sub, source, ids, course = 1) =>
  as(role, sub, 'select snapshot_id as id from create_snapshot($1, $2, $3, $4::jsonb)', [course, 'CS101', source, members(ids)]).then(r => r[0].id);

const A = await snap('service_role', null, 'brightspace', [1, 2, 3]);
const B = await snap('service_role', null, 'brightspace', [2, 3, 4, 5]);

// Users can't fake Brightspace snapshots
await fails(/only the server/, 'authenticated', U1, `select create_snapshot(1, 'x', 'brightspace', '[]')`);

// New students = in B not in A (1 dropped, 4 and 5 new)
const [cmp] = await as('authenticated', U1, 'insert into comparisons (snapshot_a, snapshot_b) values ($1, $2) returning id', [A, B]);
const fresh = await as('authenticated', U1, 'select user_id from new_students($1)', [cmp.id]);
assert.deepEqual(fresh.map(r => Number(r.user_id)), [4, 5]);

// Inactive in A still counts as "in A"; new inactive students come back flagged, after active ones
const members2 = rows => JSON.stringify(rows.map(([id, active]) => ({ user_id: id, name: `S${id}`, role: 'Learner', is_active: active })))
const IA = await as('service_role', null, 'select snapshot_id as id from create_snapshot(2, $1, $2, $3::jsonb)', ['CS102', 'brightspace', members2([[1, false]])]).then(r => r[0].id)
const IB = await as('service_role', null, 'select snapshot_id as id from create_snapshot(2, $1, $2, $3::jsonb)', ['CS102', 'brightspace', members2([[1, true], [2, false], [3, true]])]).then(r => r[0].id)
const [icmp] = await as('authenticated', U1, 'insert into comparisons (snapshot_a, snapshot_b) values ($1, $2) returning id', [IA, IB])
const inew = await as('authenticated', U1, 'select user_id, is_active from new_students($1)', [icmp.id])
assert.deepEqual(inew.map(r => [Number(r.user_id), r.is_active]), [[3, true], [2, false]])

// A must be older than B
await fails(/must be older/, 'authenticated', U1, 'insert into comparisons (snapshot_a, snapshot_b) values ($1, $2)', [B, A]);

// CSV snapshots are private to their owner
const C = await snap('authenticated', U1, 'csv', [9]);
assert.equal((await as('authenticated', U2, 'select * from snapshots where id = $1', [C])).length, 0);
assert.equal((await as('authenticated', U2, 'select * from snapshot_members where snapshot_id = $1', [C])).length, 0);
await fails(/not found/, 'authenticated', U2, 'insert into comparisons (snapshot_a, snapshot_b) values ($1, $2)', [A, C]);
assert.equal((await as('authenticated', U2, 'select * from comparisons')).length, 0);

// History is append-only: the server has no update/delete grant, and even the table owner hits the trigger
await fails(/permission denied/, 'service_role', null, 'update snapshots set course_name = $1', ['x']);
await fails(/permission denied/, 'service_role', null, 'delete from snapshot_members');
await assert.rejects(() => db.query('update snapshots set course_name = $1', ['x']), /append-only/);
await assert.rejects(() => db.query('delete from audit_log'), /append-only/);

// Audit: users may only log their own exports
await as('authenticated', U1, `insert into audit_log (action, target_id) values ('csv_exported', $1)`, [cmp.id]);
await fails(/row-level security/, 'authenticated', U1, `insert into audit_log (action) values ('snapshot_created')`);
const log = await db.query('select action, actor from audit_log order by id');
assert.deepEqual(log.rows.map(r => r.action),
  ['snapshot_created', 'snapshot_created', 'comparison_created',
   'snapshot_created', 'snapshot_created', 'comparison_created', 'snapshot_created', 'csv_exported']);

// Same members => same hash
const [h1, h2] = (await db.query('select content_hash from snapshots where id in ($1, $2) order by taken_at', [A, B])).rows;
const D = await snap('service_role', null, 'brightspace', [3, 1, 2]);
assert.equal((await db.query('select content_hash from snapshots where id = $1', [D])).rows[0].content_hash, h1.content_hash);
assert.notEqual(h1.content_hash, h2.content_hash);

// Signed-out visitors see nothing
await fails(/permission denied/, 'anon', null, 'select * from snapshots');

// Export: CSV with both hashes, formula-safe fields, logged in the same call; other users get nothing
const X = await as('service_role', null, 'select snapshot_id as id from create_snapshot(3, $1, $2, $3::jsonb)', ['CS103', 'brightspace', JSON.stringify([{ user_id: 1, name: 'A' }])]).then(r => r[0].id);
const Y = await as('service_role', null, 'select snapshot_id as id from create_snapshot(3, $1, $2, $3::jsonb)', ['CS103', 'brightspace', JSON.stringify([
  { user_id: 1, name: 'A' }, { user_id: 2, username: 'jdoe1', org_defined_id: '300123', name: '=HYPERLINK("x")', email: 'b@x.ca', is_active: true }])]).then(r => r[0].id);
const [xcmp] = await as('authenticated', U1, 'insert into comparisons (snapshot_a, snapshot_b) values ($1, $2) returning id', [X, Y]);
const [{ csv }] = await as('authenticated', U1, 'select export_new_students($1) as csv', [xcmp.id]);
const [hx, hy] = await Promise.all([X, Y].map(id => db.query('select content_hash from snapshots where id = $1', [id]).then(r => r.rows[0].content_hash)));
assert.ok(csv.includes(hx) && csv.includes(hy));
assert.ok(csv.includes(`"300123",2,"'=HYPERLINK(""x"")","b@x.ca","active"`));
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'csv_exported' and target_id = $1`, [xcmp.id])).rows[0].n, 1);
assert.ok(csv.includes('"Total",2') && csv.includes('"Enrolled at second scan",2'));
assert.deepEqual(csv.trim().split('\n').slice(-2).map(l => l.split(',').at(-1)), ['"First scan"', '"New since first scan"']);
await fails(/not found/, 'authenticated', U2, 'select export_new_students($1)', [xcmp.id]);
await fails(/permission denied/, 'anon', null, 'select export_new_students($1)', [xcmp.id]);

// Courses: add (duplicates skipped, each logged), archive hides from the nightly pick, signed-out refused
assert.equal((await as('authenticated', U1, `select track_courses('[{"org_unit_id":10,"name":" COSC 111 "},{"org_unit_id":11}]') as n`))[0].n, 2);
assert.equal((await as('authenticated', U2, `select track_courses('[{"org_unit_id":11}]') as n`))[0].n, 0);
assert.deepEqual((await db.query('select org_unit_id, name from tracked_courses order by 1')).rows.map(r => [Number(r.org_unit_id), r.name]), [[10, 'COSC 111'], [11, 'Course 11']]);
await as('authenticated', U1, 'select set_course_active(10, false)');
assert.equal(Number((await as('service_role', null, 'select org_unit_id from next_course_to_sync()'))[0].org_unit_id), 11);
await fails(/not tracked/, 'authenticated', U1, 'select set_course_active(99, false)');
await fails(/permission denied/, 'anon', null, `select track_courses('[]')`);
assert.equal((await db.query(`select count(*)::int as n from audit_log where action in ('course_added', 'course_archived')`)).rows[0].n, 3);

// Unchanged roster: no new snapshot or members, just a check on the existing one; a change saves a new one
const first = await as('service_role', null, `select * from create_snapshot(4, 'CS104', 'brightspace', $1::jsonb)`, [members([1, 2])]);
const same = await as('service_role', null, `select * from create_snapshot(4, 'CS104', 'brightspace', $1::jsonb)`, [members([2, 1])]);
assert.deepEqual([first[0].changed, same[0].changed, same[0].snapshot_id], [true, false, first[0].snapshot_id]);
assert.equal((await db.query('select count(*)::int as n from snapshot_checks where snapshot_id = $1', [first[0].snapshot_id])).rows[0].n, 2);
assert.equal((await db.query('select count(*)::int as n from snapshots where org_unit_id = 4')).rows[0].n, 1);
const moved = await as('service_role', null, `select * from create_snapshot(4, 'CS104', 'brightspace', $1::jsonb)`, [members([1, 2, 3])]);
assert.ok(moved[0].changed && moved[0].snapshot_id !== first[0].snapshot_id);
// CSV uploads are always their own snapshot
const csv1 = await as('authenticated', U1, `select * from create_snapshot(4, 'CS104', 'csv', $1::jsonb)`, [members([1, 2, 3])]);
assert.ok(csv1[0].changed);
await fails(/append-only/, 'postgres', null, 'delete from snapshot_checks');

// Remove: only courses without snapshots, logged; signed-out refused
await as('authenticated', U1, `select track_courses('[{"org_unit_id":50}]')`);
await as('authenticated', U1, 'select remove_course(50)');
assert.equal((await db.query('select count(*)::int as n from tracked_courses where org_unit_id = 50')).rows[0].n, 0);
await as('authenticated', U1, `select track_courses('[{"org_unit_id":4}]')`);
await fails(/archive it instead/, 'authenticated', U1, 'select remove_course(4)');
await fails(/not tracked/, 'authenticated', U1, 'select remove_course(50)');
await fails(/permission denied/, 'anon', null, 'select remove_course(4)');
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'course_removed'`)).rows[0].n, 1);

// Scan history: added/dropped vs the previous scan, checks per scan; course 1 went 1,2,3 -> 2,3,4,5 -> 1,2,3
const hist1 = await as('authenticated', U1, 'select learners, added, dropped from scan_history(1)');
assert.deepEqual(hist1.map(r => [r.learners, r.added, r.dropped]), [[3, 1, 2], [4, 2, 1], [3, 0, 0]]);
const hist4 = await as('authenticated', U1, 'select learners, added, checks from scan_history(4)');
assert.deepEqual(hist4.map(r => [r.learners, r.added, r.checks]), [[3, 1, 1], [2, 0, 2]]);
await fails(/permission denied/, 'anon', null, 'select * from scan_history(1)');

// Rename: display name survives a sync's name update; empty clears it; logged
await as('authenticated', U1, `select rename_course(11, '  My Course ')`);
await as('service_role', null, `update tracked_courses set name = 'From Brightspace' where org_unit_id = 11`);
assert.deepEqual((await db.query('select name, display_name from tracked_courses where org_unit_id = 11')).rows[0], { name: 'From Brightspace', display_name: 'My Course' });
await as('authenticated', U1, `select rename_course(11, '')`);
assert.equal((await db.query('select display_name from tracked_courses where org_unit_id = 11')).rows[0].display_name, null);
await fails(/permission denied/, 'anon', null, `select rename_course(11, 'x')`);
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'course_renamed'`)).rows[0].n, 2);

// Username is part of the roster fingerprint: same students, new username -> new scan
const u1 = await as('service_role', null, `select * from create_snapshot(6, 'CS106', 'brightspace', $1::jsonb)`, [JSON.stringify([{ user_id: 1, username: 'a1' }])]);
const u2 = await as('service_role', null, `select * from create_snapshot(6, 'CS106', 'brightspace', $1::jsonb)`, [JSON.stringify([{ user_id: 1, username: 'a2' }])]);
assert.ok(u1[0].changed && u2[0].changed && u1[0].snapshot_id !== u2[0].snapshot_id);
assert.equal((await db.query('select username from snapshot_members where snapshot_id = $1', [u2[0].snapshot_id])).rows[0].username, 'a2');

// Class list export: rows, scan hash, logged; other users can't export private CSV scans; anon refused
const [{ csv: roster }] = await as('authenticated', U1, 'select export_roster($1) as csv', [Y]);
assert.ok(roster.includes(hy) && roster.includes('"Learners",2') && roster.includes(`"300123",2,"'=HYPERLINK(""x"")","b@x.ca","active"`));
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'csv_exported' and target_id = $1`, [Y])).rows[0].n, 1);
await fails(/not found/, 'authenticated', U2, 'select export_roster($1)', [C]);
await fails(/permission denied/, 'anon', null, 'select export_roster($1)', [Y]);

// Offerings: import (re-import updates), linked to courses by CRN.TERM at the end of the Brightspace name
const offering = (term, crn, start, end) => ({ term, crn, subject: 'ENGL', course: '100', section: 'D11', start_date: start, end_date: end, registrar_enrolled: 2 });
const offerings = JSON.stringify([offering('202001', '31007', '2020-01-01', '2020-03-01'), offering('209901', '31008', '2099-01-01', '2099-03-01')]);
assert.equal((await as('authenticated', U1, 'select import_offerings($1::jsonb) as n', [offerings]))[0].n, 2);
assert.equal((await as('authenticated', U1, 'select import_offerings($1::jsonb) as n', [offerings]))[0].n, 2);
assert.equal((await db.query('select count(*)::int as n from course_offerings')).rows[0].n, 2);
await fails(/permission denied/, 'anon', null, `select import_offerings('[]')`);
await as('authenticated', U1, `select track_courses('[{"org_unit_id":60,"name":"ENGL-100-D11-University Writing-31007.202001"},{"org_unit_id":61,"name":"ENGL-100-D11-Writing-31008.209901"}]')`);

// Ended courses stop syncing
await db.query('update tracked_courses set last_synced_at = now() where org_unit_id not in (60, 61)');
assert.deepEqual((await as('service_role', null, 'select org_unit_id from next_course_to_sync()')).map(r => Number(r.org_unit_id)), [61]);

await as('service_role', null, `select create_snapshot(60, 'x', 'brightspace', $1::jsonb)`, [members([1, 2])]);

// Pay rates: faculty seeded, vocational unset; changes are rounded and logged; only via the function
assert.deepEqual((await as('authenticated', U1, 'select kind, amount from pay_rates order by kind')).map(r => [r.kind, r.amount]), [['completion', '76.30'], ['completion_vocational', '71.99'], ['faculty', '89.99'], ['vocational', '91.99']]);
await as('authenticated', U2, 'select set_pay_rate($1, $2)', ['vocational', 80.125]);
assert.equal((await db.query(`select amount from pay_rates where kind = 'vocational'`)).rows[0].amount, '80.13');
assert.deepEqual((await db.query(`select actor, detail from audit_log where action = 'pay_rate_changed'`)).rows.map(r => [r.actor, r.detail.to]), [[U2, 80.13]]);
await fails(/zero or more/, 'authenticated', U1, 'select set_pay_rate($1, $2)', ['faculty', -1]);
await fails(/unknown rate/, 'authenticated', U1, 'select set_pay_rate($1, $2)', ['other', 1]);
await fails(/permission denied/, 'authenticated', U1, `update pay_rates set amount = 1`);
await fails(/permission denied/, 'anon', null, 'select set_pay_rate($1, $2)', ['faculty', 1]);

// Payment reports from Banner class lists
const cl = (rows) => JSON.stringify(rows.map(([crn, sid, start]) => ({ term: '202630', crn, subject: 'ENGL', number: crn === '1' ? '100' : '200', section: 'D11', student_id: sid, first_name: 'S', last_name: sid, start_date: start })));
const R1 = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2026-09-27T07:00:00', cl([['1', 'a', '2026-09-09'], ['1', 'b', '2026-09-09'], ['2', 'x', '2026-09-20']])]))[0].id;
await fails(/already uploaded/, 'authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-09-27T07:00:00', cl([])]);
await fails(/permission denied/, 'anon', null, 'select import_class_list($1, $2::jsonb)', ['2026-01-01T00:00:00', cl([])]);
let prev = await as('authenticated', U1, 'select * from payment_preview($t$202630$t$)');
// course 1 started Sep 9 -> payable from Sep 27; course 2 started Sep 20 -> still in add/drop
assert.deepEqual(prev.map(p => [p.crn, p.payable, p.students.length, p.rate]), [['1', true, 2, '89.99'], ['2', false, 0, '89.99']]);
const run1 = (await as('authenticated', U1, 'select finalize_payment($1, $t$202630$t$) as id', [R1]))[0].id;
await fails(/no new students/, 'authenticated', U1, 'select finalize_payment($1, $t$202630$t$)', [R1]);
// Next upload: b dropped, c joined, a still there; course 2 now payable
const R2 = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2026-10-14T07:00:00', cl([['1', 'a', '2026-09-09'], ['1', 'c', '2026-09-09'], ['2', 'x', '2026-09-20']])]))[0].id;
await fails(/newer class list/, 'authenticated', U1, 'select finalize_payment($1, $t$202630$t$)', [R1]);
prev = await as('authenticated', U1, 'select * from payment_preview($t$202630$t$)');
assert.deepEqual(prev.map(p => [p.crn, p.students.map(s => s.student_id)]), [['1', ['c']], ['2', ['x']]]);
// Vocational rate unset -> can't finalize a vocational course with students
await as('authenticated', U1, `select set_course_kind('ENGL', '200', 'vocational')`);
await db.query(`update pay_rates set amount = null where kind = 'vocational'`);
await fails(/rate is not set/, 'authenticated', U1, 'select finalize_payment($1, $t$202630$t$)', [R2]);
await as('authenticated', U1, 'select set_pay_rate($1, $2)', ['vocational', 50]);
const run2 = (await as('authenticated', U1, 'select finalize_payment($1, $t$202630$t$) as id', [R2]))[0].id;
// b re-registers: already paid in run 1, so not paid again; a never repeats either
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-01T07:00:00', cl([['1', 'a', '2026-09-09'], ['1', 'b', '2026-09-09'], ['1', 'c', '2026-09-09']])]);
assert.deepEqual((await as('authenticated', U1, 'select * from payment_preview($t$202630$t$)')).map(p => p.students.length), [0]);
await fails(/duplicate key/, 'postgres', null, `insert into pay_run_lines (run_id, term, crn, instructor, student_id, kind, rate) values ($1, '202630', '1', 'x', 'a', 'faculty', 1)`, [run2]);
// Summary and paid flags
const sum2 = await as('authenticated', U1, 'select * from pay_run_summary($1)', [run2]);
assert.deepEqual(sum2.map(s => [s.crn, s.kind, s.students, s.amount, s.paid]), [['1', 'faculty', 1, '89.99', false], ['2', 'vocational', 1, '50.00', false]]);
await as('authenticated', U2, 'select set_instructor_paid($1, $2, true)', [run2, 'Unknown instructor']);
assert.equal((await as('authenticated', U1, 'select paid from instructor_payments where run_id = $1', [run2]))[0].paid, true);
await fails(/not in this payment report/, 'authenticated', U1, 'select set_instructor_paid($1, $2, true)', [run2, 'Nobody']);
const [{ csv: runCsv }] = await as('authenticated', U1, 'select export_pay_run($1) as csv', [run1]);
assert.equal(runCsv.trim().split('\n').length, 3);
await fails(/permission denied/, 'anon', null, 'select * from payment_preview($t$202630$t$)');

// Instructor fallback: a tracked Brightspace course with the same CRN.TERM supplies names; Banner's offering wins
await as('authenticated', U1, `select track_courses('[{"org_unit_id":70,"name":"ENGL-100-D11-University Writing-1.202630"}]')`);
await db.query(`update tracked_courses set instructors = '{"Pat Morgan","Sam Lee"}' where org_unit_id = 70`);
let p1 = (await as('authenticated', U1, 'select * from payment_preview($t$202630$t$)'))[0];
assert.deepEqual([p1.instructor, p1.instructor_source], ['Pat Morgan / Sam Lee', 'brightspace']);
await as('authenticated', U1, 'select import_offerings($1::jsonb)', [JSON.stringify([{ ...offering('202630', '1', '2026-09-09', '2026-12-08'), instructor: 'Willow, Timothy' }])]);
p1 = (await as('authenticated', U1, 'select * from payment_preview($t$202630$t$)'))[0];
assert.deepEqual([p1.instructor, p1.instructor_source], ['Willow, Timothy', 'banner']);

// "Tutor payments" layout: no dates in the list (taken from the offering), vocational tag fills an unset rate type only
const noDates = (crn, sid, vocational) => ({ term: '202630', crn, subject: 'ENGL', number: crn === '1' ? '100' : '300', section: 'D11', student_id: sid, vocational });
// ENGL 300 isn't in 202630's offerings, so the safety check skips it
await fails(/none of the 1 rows match/, 'authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-02T07:00:00', JSON.stringify([noDates('9', 'z', false)])]);
assert.equal((await db.query(`select count(*)::int as n from class_list_reports where as_of = '2026-11-02T15:00:00Z'`)).rows[0].n, 0);
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-02T07:00:00', JSON.stringify([noDates('1', 'd', true)])]);
assert.equal((await db.query(`select start_date::text from class_list_rows where student_id = 'd'`)).rows[0].start_date, '2026-09-09');
assert.deepEqual((await db.query(`select number, kind from course_kinds order by number`)).rows.map(r => [r.number, r.kind]), [['100', 'vocational'], ['200', 'vocational']]);
await as('authenticated', U1, `select set_course_kind('ENGL', '100', 'faculty')`);
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-03T07:00:00', JSON.stringify([noDates('1', 'd', true)])]);
assert.equal((await db.query(`select kind from course_kinds where number = '100'`)).rows[0].kind, 'faculty');

// Base lists and terms: the term's first payment is its base, later ones new-learner payments
assert.deepEqual((await db.query(`select kind from pay_runs where term = '202630' order by created_at`)).rows.map(r => r.kind), ['base', 'new_learners']);
await fails(/can no longer be undone/, 'authenticated', U1, `select undo_base_list('202630')`);
const W = JSON.stringify([{ term: '202710', crn: '5', subject: 'MATH', number: '112', section: 'D11', student_id: 'w1', start_date: '2027-01-11' },
                          { term: '202710', crn: '5', subject: 'MATH', number: '112', section: 'D11', student_id: 'w2', start_date: '2027-01-11' }]);
const RW = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2027-02-01T07:00:00', W]))[0].id;
assert.equal((await as('authenticated', U1, `select * from payment_preview('202710')`)).length, 1); // only that term
const baseW = (await as('authenticated', U1, `select finalize_payment($1, '202710') as id`, [RW]))[0].id;
assert.equal((await db.query('select kind from pay_runs where id = $1', [baseW])).rows[0].kind, 'base');
await fails(/duplicate key/, 'postgres', null, `insert into pay_runs (report_id, term, kind) values ($1, '202710', 'base')`, [RW]);
assert.equal((await as('authenticated', U1, `select * from payment_preview('202710')`))[0].students.length, 0);
await as('authenticated', U2, `select undo_base_list('202710')`);
assert.equal((await db.query(`select count(*)::int as n from pay_run_lines where term = '202710'`)).rows[0].n, 0);
assert.equal((await as('authenticated', U1, `select * from payment_preview('202710')`))[0].students.length, 2);
await assert.rejects(() => db.query(`delete from pay_run_lines where true`), /append-only/); // guard back on
const terms = await as('authenticated', U1, 'select * from payment_terms()');
assert.deepEqual(terms.map(t => [t.term, t.has_base, t.archived]), [['202710', false, false], ['202630', true, false]]);
// Archived terms can't be paid or rebased
await as('authenticated', U1, `select set_term_archived('202710', true)`);
await fails(/archived/, 'authenticated', U1, `select finalize_payment($1, '202710')`, [RW]);
assert.equal((await as('authenticated', U1, 'select archived from payment_terms() where term = $1', ['202710']))[0].archived, true);
await as('authenticated', U1, `select set_term_archived('202710', false)`);
await fails(/permission denied/, 'anon', null, `select set_term_archived('202710', true)`);

// Completions: only from lists with grades; completed learners paid once, on top of their enrolment payment
const G = JSON.stringify([
  { term: '202630', crn: '1', subject: 'ENGL', number: '100', section: 'D11', student_id: 'a', start_date: '2026-09-09', completed: true },
  { term: '202630', crn: '1', subject: 'ENGL', number: '100', section: 'D11', student_id: 'c', start_date: '2026-09-09', completed: false }]);
assert.equal((await as('authenticated', U1, `select * from completion_preview('202630')`)).length, 0); // no list with grades yet
const RG = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb, true) as id', ['2026-11-10T07:00:00', G]))[0].id;
let comp = await as('authenticated', U1, `select * from completion_preview('202630')`);
assert.deepEqual(comp.map(c => [c.crn, c.kind, c.rate, c.students.map(x => x.student_id)]), [['1', 'completion', '76.30', ['a']]]);
assert.deepEqual((await as('authenticated', U1, `select * from payment_preview('202630')`)).map(p => p.students.length), [0]); // a and c already paid for enrolment
// A later list without grades doesn't hide completions
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-11T07:00:00', cl([['1', 'a', '2026-09-09']])]);
assert.equal((await as('authenticated', U1, `select * from completion_preview('202630')`))[0].report_id, RG);
const runC = (await as('authenticated', U1, `select finalize_completions($1, '202630') as id`, [RG]))[0].id;
assert.equal((await db.query('select kind from pay_runs where id = $1', [runC])).rows[0].kind, 'completion');
assert.equal((await as('authenticated', U1, `select * from completion_preview('202630')`))[0].students.length, 0);
await fails(/no new completions/, 'authenticated', U1, `select finalize_completions($1, '202630')`, [RG]);
await fails(/duplicate key/, 'postgres', null, `insert into pay_run_lines (run_id, term, crn, instructor, student_id, kind, rate) values ($1, '202630', '1', 'x', 'a', 'completion', 1)`, [runC]);
assert.deepEqual((await as('authenticated', U1, 'select students, amount from pay_run_summary($1)', [runC])).map(r => [r.students, r.amount]), [[1, '76.30']]);
await fails(/permission denied/, 'anon', null, `select * from completion_preview('202630')`);

// The graded layout of an already-uploaded report (same "data as of") is accepted once
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb, true)', ['2026-11-11T07:00:00', G]);
await fails(/already uploaded/, 'authenticated', U1, 'select import_class_list($1, $2::jsonb, true)', ['2026-11-11T07:00:00', G]);
await fails(/already uploaded/, 'authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-11-11T07:00:00', G]);

// Paper trail: who marked whom paid/unpaid and when, for everyone (display name, else email)
await db.query(`update auth.users set email = 'two@example.com' where id = $1`, [U2]);
await db.query(`update auth.users set raw_user_meta_data = '{"display_name":"Pat"}' where id = $1`, [U1]);
await as('authenticated', U1, 'select set_instructor_paid($1, $2, false)', [run2, 'Unknown instructor']);
const trail = await as('authenticated', U1, `select instructor, paid, by_name from payment_trail('202630') where run_id = $1`, [run2]);
assert.deepEqual(trail.map(t => [t.paid, t.by_name]), [[true, 'two@example.com'], [false, 'Pat']]);
await fails(/permission denied/, 'anon', null, `select * from payment_trail('202630')`);

// Courses and Compare on Banner uploads
const lists = await as('authenticated', U1, `select * from term_class_lists('202630')`);
assert.ok(lists.length >= 5 && new Date(lists[0].as_of) >= new Date(lists.at(-1).as_of));
const tc = await as('authenticated', U1, `select * from term_courses('202630')`);
const c1 = tc.find(c => c.crn === '1');
assert.deepEqual([c1.instructor, c1.paid_enrolment, c1.paid_completion, c1.payable_from.toISOString().slice(0, 10)], ['Willow, Timothy', 3, 1, '2026-09-27']);
const hist = await as('authenticated', U1, `select * from course_history('202630', '1') order by as_of`);
assert.deepEqual(hist.slice(0, 2).map(h => [h.enrolled, h.added, h.dropped]), [[2, 0, 0], [2, 1, 1]]); // Sep 27: a,b; Oct 14: a,c (c in, b out)
const learners = await as('authenticated', U1, `select * from course_learners('202630', '1')`);
const la = learners.find(l => l.student_id === 'a');
assert.ok(la.enrolment_paid_at && la.enrolment_kind === 'base' && la.completion_paid_at && la.completed);
assert.equal(learners.find(l => l.student_id === 'b').enrolment_kind, 'base');
const cmp1 = await as('authenticated', U1, `select crn, student_id, change from compare_class_lists($1, $2, '202630')`, [R1, R2]);
assert.deepEqual(cmp1.map(r => [r.crn, r.student_id, r.change]), [['1', 'c', 'added'], ['1', 'b', 'dropped']]);
const cmp2 = await as('authenticated', U1, `select crn, student_id, change from compare_class_lists($1, $2, '202630')`, [R2, RG]);
assert.deepEqual(cmp2.map(r => [r.crn, r.student_id, r.change]), [['1', 'a', 'completed'], ['2', 'x', 'dropped']]);
await fails(/permission denied/, 'anon', null, `select * from term_courses('202630')`);

// Baseline per term: replaces start + 18; can't change once the base list is set
const W2 = JSON.stringify([{ term: '202720', crn: '7', subject: 'BUAD', number: '113', section: 'D11', student_id: 'm1', start_date: '2027-05-03' }]);
const RM = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2027-05-17T07:00:00', W2]))[0].id;
let pm = (await as('authenticated', U1, `select * from payment_preview('202720')`))[0];
assert.deepEqual([pm.payable, pm.payable_from.toISOString().slice(0, 10)], [false, '2027-05-21']); // default start + 18
await as('authenticated', U1, `select set_term_baseline('202720', '2027-05-17')`);
pm = (await as('authenticated', U1, `select * from payment_preview('202720')`))[0];
assert.deepEqual([pm.payable, pm.payable_from.toISOString().slice(0, 10), pm.students.length], [true, '2027-05-17', 1]);
assert.equal((await as('authenticated', U1, `select payable_from from term_courses('202720')`))[0].payable_from.toISOString().slice(0, 10), '2027-05-17');
await as('authenticated', U1, `select finalize_payment($1, '202720')`, [RM]);
await fails(/already set; undo it/, 'authenticated', U1, `select set_term_baseline('202720', '2027-05-20')`);
await fails(/permission denied/, 'anon', null, `select set_term_baseline('202720', '2027-05-20')`);
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'baseline_set'`)).rows[0].n, 1);

// Safety check: rows for courses not in the term's offerings are skipped and counted
const mixed = JSON.stringify([
  { term: '202630', crn: '1', subject: 'ENGL', number: '100', section: 'D11', student_id: 'g1', start_date: '2026-09-09' },
  { term: '202630', crn: '99999', subject: 'XXXX', number: '101', section: '001', student_id: 'g2', start_date: '2026-09-09' }]);
const RX = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2026-12-05T07:00:00', mixed]))[0].id;
assert.deepEqual((await db.query('select enrolments, skipped from class_list_reports where id = $1', [RX])).rows[0], { enrolments: 1, skipped: 1 });
assert.equal((await db.query(`select count(*)::int as n from class_list_rows where report_id = $1 and crn = '99999'`, [RX])).rows[0].n, 0);
await fails(/none of the 1 rows match/, 'authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-12-06T07:00:00', JSON.stringify([JSON.parse(mixed)[1]])]);

// Instructor directory from the payroll memo; late registrations set aside from the base list stay unpaid
const memoRows = JSON.stringify([
  { instructor: 'HAZEL, JOE', tutor_id: '300900001', subject: 'MATH', number: '112', intake: 'SJM', count: 1 },
  { instructor: 'NOBODY, X', tutor_id: '1', subject: 'XXXX', number: '1', intake: 'S', count: 3 }]);
const imp = (await as('authenticated', U1, `select import_payroll_memo('202710', $1::jsonb) as r`, [memoRows]))[0].r;
assert.deepEqual(imp, { saved: 1, unmatched: ['XXXX 1 (no such course this term)'] });
let w = (await as('authenticated', U1, `select * from payment_preview('202710')`))[0];
assert.deepEqual([w.instructor, w.instructor_source, w.tutor_id, w.intake], ['HAZEL, JOE', 'directory', '300900001', 'SJM']);
const baseW2 = (await as('authenticated', U1, `select finalize_payment($1, '202710', $2::jsonb) as id`, [RW, JSON.stringify([{ crn: '5', student_id: 'w2' }])]))[0].id;
assert.deepEqual((await db.query('select student_id from pay_run_lines where run_id = $1', [baseW2])).rows.map(r => r.student_id), ['w1']);
assert.deepEqual((await as('authenticated', U1, `select * from payment_preview('202710')`))[0].students.map(x => x.student_id), ['w2']);
await fails(/only be set aside when setting the base list/, 'authenticated', U1, `select finalize_payment($1, '202710', $2::jsonb)`, [RW, JSON.stringify([{ crn: '5', student_id: 'w2' }])]);
const lateW = (await as('authenticated', U1, `select finalize_payment($1, '202710') as id`, [RW]))[0].id;
assert.equal((await db.query('select kind from pay_runs where id = $1', [lateW])).rows[0].kind, 'new_learners');
const sumW = (await as('authenticated', U1, 'select * from pay_run_summary($1)', [lateW]))[0];
assert.deepEqual([sumW.instructor, sumW.tutor_id, sumW.intake], ['HAZEL, JOE', '300900001', 'SJM']);
await as('authenticated', U1, `select set_course_instructor('202710', '5', '', null, null)`);
assert.equal((await as('authenticated', U1, `select * from course_instructor('202710', '5')`))[0].instructor, 'Unknown instructor');
// Vocational courses use the vocational completion rate
await as('authenticated', U1, `select set_course_kind('MATH', '112', 'vocational')`);
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb, true)', ['2027-04-01T07:00:00',
  JSON.stringify([{ term: '202710', crn: '5', subject: 'MATH', number: '112', section: 'D11', student_id: 'w1', start_date: '2027-01-11', completed: true }])]);
assert.deepEqual((await as('authenticated', U1, `select kind, rate from completion_preview('202710')`)).map(r => [r.kind, r.rate]), [['completion_vocational', '71.99']]);
await fails(/permission denied/, 'anon', null, `select import_payroll_memo('202710', '[]')`);

// Completions stay payable on an archived term (late grades, extensions); registrations don't
await as('authenticated', U1, `select set_term_archived('202710', true)`);
await fails(/archived/, 'authenticated', U1, `select finalize_payment($1, '202710')`, [RW]);
const RC = (await as('authenticated', U1, `select * from completion_preview('202710')`))[0].report_id;
assert.equal((await as('authenticated', U1, `select finalize_completions($1, '202710') as id`, [RC])).length, 1);
await as('authenticated', U1, `select set_term_archived('202710', false)`);

// Go-back tools: delete an unused upload; undo the latest payment while nobody in it is marked paid
const RD = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2027-04-02T07:00:00',
  JSON.stringify([{ term: '202710', crn: '5', subject: 'MATH', number: '112', section: 'D11', student_id: 'w9', start_date: '2027-01-11' }])]))[0].id;
await as('authenticated', U2, 'select delete_class_list($1)', [RD]);
assert.equal((await db.query('select count(*)::int as n from class_list_rows where report_id = $1', [RD])).rows[0].n, 0);
await fails(/payment was built from this class list/, 'authenticated', U1, 'select delete_class_list($1)', [RW]);
await assert.rejects(() => db.query('delete from class_list_rows where true'), /append-only/);
const lastW = (await db.query(`select id, kind from pay_runs where term = '202710' order by created_at desc limit 1`)).rows[0];
assert.equal(lastW.kind, 'completion');
const undone = (await as('authenticated', U1, `select undo_last_payment('202710') as r`))[0].r;
assert.deepEqual(undone, { kind: 'completion', students: 1 });
assert.equal((await as('authenticated', U1, `select * from completion_preview('202710')`))[0].students.length, 1); // payable again
const nextW = (await db.query(`select id from pay_runs where term = '202710' order by created_at desc limit 1`)).rows[0].id;
await as('authenticated', U1, 'select set_instructor_paid($1, $2, true)', [nextW, 'HAZEL, JOE']);
await fails(/already marked paid/, 'authenticated', U1, `select undo_last_payment('202710')`);
await fails(/has no payments/, 'authenticated', U1, `select undo_last_payment('209999')`);
assert.equal((await db.query(`select count(*)::int as n from audit_log where action in ('class_list_deleted', 'payment_undone')`)).rows[0].n, 2);

// Registration codes: only AU, IR, PR and RE are kept; waitlisted and dropped rows are left out and counted
const coded = JSON.stringify(['IR', 'RE', 'PR', 'AU', 'WL', 'NP', 'DD', 'ix'].map((code, i) =>
  ({ term: '202710', crn: '5', subject: 'MATH', number: '112', section: 'D11', student_id: 'c' + i, start_date: '2027-01-11', registration_code: code })));
const RR = (await as('authenticated', U1, 'select import_class_list($1, $2::jsonb) as id', ['2027-04-03T07:00:00', coded]))[0].id;
assert.deepEqual((await db.query('select enrolments, not_registered from class_list_reports where id = $1', [RR])).rows[0], { enrolments: 4, not_registered: 4 });
assert.deepEqual((await db.query('select student_id from class_list_rows where report_id = $1 order by 1', [RR])).rows.map(r => r.student_id), ['c0', 'c1', 'c2', 'c3']);
assert.deepEqual((await as('authenticated', U1, `select * from payment_preview('202710')`))[0].students.map(st => st.code).sort(), ['AU', 'IR', 'PR', 'RE']);

// Dashboard: one call returns what the Payments tab shows
const dash = (await as('authenticated', U1, `select term_dashboard('202630') as d`))[0].d;
assert.equal(dash.runs.length, (await db.query(`select count(*)::int as n from pay_runs where term = '202630'`)).rows[0].n);
assert.equal(Object.keys(dash.summaries).length, dash.runs.length);
assert.ok(Array.isArray(dash.preview) && Array.isArray(dash.completions) && Array.isArray(dash.uploads) && dash.is_admin === false);
await fails(/permission denied/, 'anon', null, `select term_dashboard('202630')`);
// Only admins can purge
await fails(/only app admins/, 'authenticated', U1, `select purge_payment_data('PURGE')`);
await db.query('insert into app_admins (user_id) values ($1)', [U1]);
assert.equal((await as('authenticated', U1, `select term_dashboard('202630') as d`))[0].d.is_admin, true);

// Purge: needs the typed word, clears payment data even past the append-only guard, keeps rates and Brightspace data, logged
await fails(/type PURGE/, 'authenticated', U1, `select purge_payment_data('purge')`);
await fails(/permission denied/, 'anon', null, `select purge_payment_data('PURGE')`);
const snapsBefore = (await db.query('select count(*)::int as n from snapshots')).rows[0].n;
const [{ counts }] = await as('authenticated', U1, `select purge_payment_data('PURGE') as counts`);
assert.ok(counts.payment_reports >= 2 && counts.class_lists >= 3);
for (const t of ['class_list_reports', 'class_list_rows', 'pay_runs', 'pay_run_lines', 'instructor_payments', 'course_offerings', 'course_kinds', 'term_baselines'])
  assert.equal((await db.query(`select count(*)::int as n from ${t}`)).rows[0].n, 0, t);
assert.equal((await db.query('select count(*)::int as n from pay_rates')).rows[0].n, 4);
assert.equal((await db.query('select count(*)::int as n from snapshots')).rows[0].n, snapsBefore);
await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', ['2026-12-01T07:00:00', cl([['1', 'a', '2026-09-09']])]);
await assert.rejects(() => db.query('delete from class_list_rows'), /append-only/); // guard is back on
assert.equal((await db.query(`select count(*)::int as n from audit_log where action = 'payment_data_purged'`)).rows[0].n, 1);

// Tutor emails: staff can save and read them (latest wins, lower-cased), bad addresses are refused, anon can't see them
assert.equal((await as('authenticated', U1, `select import_instructor_emails('[{"name_key":"aspen, david","name":"David Aspen","email":"DA@Example.com"}]') as n`))[0].n, 1);
await as('authenticated', U1, `select import_instructor_emails('[{"name_key":"aspen, david","name":"David Aspen","email":"david@example.com"}]')`);
assert.deepEqual(await as('authenticated', U2, 'select name_key, email from instructor_emails'), [{ name_key: 'aspen, david', email: 'david@example.com' }]);
await fails(/check constraint/, 'authenticated', U1, `select import_instructor_emails('[{"name_key":"x","name":"X","email":"not-an-email"}]')`);
await fails(/permission denied/, 'anon', null, 'select * from instructor_emails');
// Removing one: gone for everyone, logged with the name; removing a missing one is a quiet 0; anon can't
await fails(/permission denied/, 'anon', null, `select remove_instructor_email('aspen, david')`);
assert.equal((await as('authenticated', U1, `select remove_instructor_email(' Aspen, David ') as n`))[0].n, 1);
assert.deepEqual(await as('authenticated', U2, 'select name_key from instructor_emails'), []);
assert.equal((await as('authenticated', U1, `select remove_instructor_email('aspen, david') as n`))[0].n, 0);
assert.deepEqual((await db.query(`select detail from audit_log where action = 'instructor_email_removed'`)).rows, [{ detail: { name: 'David Aspen' } }]);

// Activity: staff see everyone's audit rows, newest first, paged; anon can't
const page1 = await as('authenticated', U2, 'select id, action, by_name from activity(null, 3)');
assert.equal(page1.length, 3);
assert.ok(page1[0].id > page1[1].id && page1[1].id > page1[2].id);
assert.ok((await as('authenticated', U2, 'select count(*)::int as n from activity(null, 500) where by_name is null or by_name is not null'))[0].n
  > (await as('authenticated', U2, 'select count(*)::int as n from audit_log'))[0].n); // more than the user's own rows
assert.ok((await as('authenticated', U2, 'select id from activity($1, 3)', [page1[2].id])).every((r) => r.id < page1[2].id));
await fails(/permission denied/, 'anon', null, 'select * from activity()');

// Admin password reset: admins only, minimum length checked before anything changes
await fails(/only app admins/, 'authenticated', U2, `select admin_reset_password('x@staff.invalid', 'longenough')`);
await fails(/at least 8/, 'authenticated', U1, `select admin_reset_password('x@staff.invalid', 'short')`);
await fails(/permission denied/, 'anon', null, `select admin_reset_password('x@staff.invalid', 'longenough')`);

// Usernames: unique, own only, used for sign-in lookup (anon can look up a login) and shown as "who"
await db.query(`update auth.users set email = 'u1@example.com' where id = $1`, [U1]);
assert.equal((await as('authenticated', U1, `select set_username(' JSmith ') as v`))[0].v, 'jsmith');
await fails(/taken/, 'authenticated', U2, `select set_username('jsmith')`);
await fails(/3 to 30/, 'authenticated', U2, `select set_username('a b')`);
await db.query(`update auth.users set email = 'kept@staff.invalid' where id = $1`, [U2]);
await fails(/taken/, 'authenticated', U1, `select set_username('kept')`); // someone signs in as kept@staff.invalid
assert.equal((await as('anon', null, `select login_email('JSMITH') as e`))[0].e, 'u1@example.com');
assert.equal((await as('anon', null, `select login_email('nobody') as e`))[0].e, null);
await fails(/permission denied/, 'anon', null, `select set_username('x123')`);
assert.equal((await as('authenticated', U2, `select by_name from activity(null, 1)`))[0].by_name, 'jsmith'); // the username_set row

// Pay period start: set, read by any staff, cleared back to the base list day; anon can't
await as('authenticated', U1, `select set_pay_period_start('202630', '2026-10-27')`);
assert.equal((await as('authenticated', U2, `select start_date::text as d from pay_period_starts where term = '202630'`))[0].d, '2026-10-27');
await as('authenticated', U1, `select set_pay_period_start('202630', null)`);
assert.equal((await as('authenticated', U2, `select count(*)::int as n from pay_period_starts`))[0].n, 0);
await fails(/permission denied/, 'anon', null, `select set_pay_period_start('202630', '2026-10-27')`);

// Statistics: three uploads in a fresh term. c1: a,b,c → a,b,d (c dropped, d late) → a,b,c,d (c back); c2: x → x → none.
const tl = (rows) => JSON.stringify(rows.map(([crn, sid]) => ({ term: '202710', crn, subject: 'HIST', number: crn === 'c1' ? '112' : '120', section: 'D11',
  student_id: sid, first_name: 'S', last_name: sid, start_date: '2027-01-05', registration_code: 'RE' })))
for (const [at, rows] of [['2027-01-10T07:00:00', [['c1', 'a'], ['c1', 'b'], ['c1', 'c'], ['c2', 'x']]],
                          ['2027-01-15T07:00:00', [['c1', 'a'], ['c1', 'b'], ['c1', 'd'], ['c2', 'x']]],
                          ['2027-01-20T07:00:00', [['c1', 'a'], ['c1', 'b'], ['c1', 'c'], ['c1', 'd']]]])
  await as('authenticated', U1, 'select import_class_list($1, $2::jsonb)', [at, tl(rows)]);
const st = (await as('authenticated', U2, `select term_statistics('202710') as s`))[0].s;
assert.equal(st.uploads, 3);
assert.equal(st.from_base, false);
const byCrn = Object.fromEntries(st.courses.map((c) => [c.crn, [c.at_start, c.now, c.drops, c.reregistered, c.late]]));
assert.deepEqual(byCrn, { c1: [3, 4, 1, 1, 1], c2: [1, 0, 1, 0, 0] });
assert.deepEqual(st.events.map((e) => `${e.as_of.slice(5, 10)} ${e.crn} ${e.student_id} ${e.change}`).sort(),
  ['01-15 c1 c dropped', '01-15 c1 d added', '01-20 c1 c re-registered', '01-20 c2 x dropped']);
await fails(/permission denied/, 'anon', null, `select term_statistics('202710')`);

console.log('all checks passed');
