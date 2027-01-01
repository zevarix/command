"""Run with python3 scripts/test-online-db.py from a checkout after npm ci.

No credentials or URL are accepted. All SQL runs inside one disposable Postgres
container, using private memory storage, Unix socket only and no network.
"""
import json
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

IMAGE = "postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325"
MIGRATION = Path("supabase/migrations/20270101000100_command_pilot.sql")
BOOTSTRAP = """
-- A small local contract fixture. Nothing connects to a Supabase project.
create role anon;
create role authenticated;
create role service_role bypassrls;
alter default privileges grant execute on functions to anon, authenticated, service_role;
alter default privileges grant all on tables to anon, authenticated, service_role;
create schema auth;
create table auth.users(
  id uuid primary key, deleted_at timestamptz, banned_until timestamptz,
  is_anonymous boolean default false, email_confirmed_at timestamptz, phone_confirmed_at timestamptz
);
create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
"""

# First create the snapshots by playing through the room host and fixture.
# An activation and the following order form one user command. Capture the
# original defender's view before checking its recovery through jsonb.
GENERATE = """
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Rooms} from './src/connected/rooms.ts'
const tape = JSON.parse(readFileSync('tests/fixtures/relay-07.json'))
const now = Date.now()
const host = new Rooms({slots:2,allowance:4,now:()=>now,deal:()=>tape.setup.seed})
const seats = {A:host.identify('alice'), B:host.identify('bob')}
const queue = {type:'queue',pack:'stargazer.foundations'}
const {room} = host.send(seats.A,queue)
const created = host.exportState()
const {view} = host.send(seats.B,queue)
const steps = [{seat:'B',snapshot:host.exportState()}]
let pending
let active = view
while(!active.outcome) {
  const seat = active.decision
  const own = host.read(seats[seat])
  const {revision,legal} = own.view
  if(revision===15){
    assert.ok(own.view.pending)
    pending = own
  }
  const order = legal.find(a=>a.id===tape.steps[revision].command.action)
  const command = {type:'play',room,revision,action:order.id}
  if(order.kind==='activate')Object.assign(command,{piece:order.piece,action:tape.steps[revision+1].command.action})
  const result = host.send(seats[seat],command)
  steps.push({seat,snapshot:host.exportState()})
  active = result.view
}
assert.equal(active.revision,42)
assert.ok(pending)
console.log(JSON.stringify({created,steps,pending,now}))
"""
REPLAY = """
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Rooms} from './src/connected/rooms.ts'
const {saved,pending,now} = JSON.parse(readFileSync(0,'utf8'))
const restored = Rooms.restore(saved,{now:()=>now})
const state = restored.read(restored.identify(pending.view.self==='A'?'alice':'bob'))
assert.deepEqual(JSON.parse(JSON.stringify(state)),pending)
assert.ok(state.view.pending)
assert.equal(state.view.revision,15)
"""

def node(script, data=None):
    return subprocess.run(
        ["node", "--import", "tsx", "--input-type=module", "-e", script],
        text=True, input=json.dumps(data), check=True, stdout=subprocess.PIPE, timeout=30
    ).stdout


def exercise(container):
    def sql(script, expect_error=None):
        result = subprocess.run(
            ["docker", "exec", "-i", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"],
            input=script, text=True, capture_output=True, timeout=15
        )
        if expect_error:
            assert result.returncode and expect_error in result.stderr, result.stderr
        elif result.returncode:
            raise RuntimeError(result.stderr)
        return result.stdout.strip()

    sql(BOOTSTRAP)
    sql("begin;\n" + MIGRATION.read_text() + "\ncommit;")
    print("Applied migration on PostgreSQL", sql("show server_version"))
    users = [str(uuid.uuid4()) for _ in range(5)]
    sessions = [str(uuid.uuid4()) for _ in users]

    def args(i, sid=None):
        return f"'{users[i]}','{sid or sessions[i]}'"

    def rpc(call):
        return json.loads(sql(f"set role service_role; select public.{call};"))

    def read(i=0, sid=None):
        return rpc(f"command_open({args(i,sid)})")

    def commit(i, version, snapshot, created=False):
        body = json.dumps(snapshot).replace("'", "''")
        return rpc(f"command_commit({args(i)},{version},'{body}'::jsonb,{str(created).lower()})")

    # Even a direct role connection with guessed IDs must not reach snapshots.
    for role in ["anon", "authenticated"]:
        for operation in [
            f"public.command_open({args(0)})",
            f"public.command_commit({args(0)},0,'{{}}',true)",
            f"command_private.step({args(0)},true,null,null,null)",
            "* from command_private.control", "* from command_private.pilots"
        ]:
            sql(f"set role {role}; select {operation};", "permission denied")
    sql("set role service_role; select * from command_private.control", "permission denied")
    assert sql("select count(*) from pg_class where relnamespace='command_private'::regnamespace and relrowsecurity") == "2"

    for slot, (user, sid) in enumerate(zip(users, sessions), 1):
        sql(f"insert into auth.users(id,email_confirmed_at) values ('{user}',now());"
            f"insert into auth.sessions(id,user_id) values ('{sid}','{user}');")
        sql(f"insert into command_private.pilots(slot,user_id) values ({slot},'{user}');",
            "check constraint" if slot == 5 else None)

    denied = {"ok": False, "error": "denied"}
    conflict = {"ok": False, "error": "conflict"}
    capacity = {"ok": False, "error": "capacity"}
    ok = {"ok": True}
    assert read(4) == read(0,sessions[1]) == denied
    for set_to, restore in [
        ("email_confirmed_at=null", "email_confirmed_at=now()"),
        ("is_anonymous=true", "is_anonymous=false"),
        ("deleted_at=now()", "deleted_at=null"),
        ("banned_until='infinity'", "banned_until=null")
    ]:
        sql(f"update auth.users set {set_to} where id='{users[0]}'")
        assert read() == denied
        sql(f"update auth.users set {restore} where id='{users[0]}'")
    sql(f"update auth.sessions set not_after=now() where id='{sessions[0]}'")
    assert read() == denied
    sql(f"update auth.sessions set not_after=null where id='{sessions[0]}'")
    print("RLS, ACLs, unapproved identity, mismatched/expired session, confirmation and account status passed")

    fixture = json.loads(node(GENERATE))
    created = fixture["created"]
    assert commit(0,0,created,True) == conflict
    first = read()
    assert first["ok"] and not first["admit"] and first["state"] is None
    assert isinstance(first["now_ms"], int) and abs(first["now_ms"] - time.time()*1000) < 30000
    assert commit(0,0,created,True) == {"ok": False, "error": "closed"}
    sql("update command_private.control set accepting=true")
    assert read()["admit"]
    sql("update command_private.control set accepting=false")
    assert commit(0,0,created,True) == {"ok": False, "error": "closed"}
    sql("update command_private.control set accepting=true")
    assert read()["admit"]
    sql(f"delete from auth.sessions where id='{sessions[0]}'")
    assert commit(0,0,created,True) == read() == denied
    sql(f"insert into auth.sessions(id,user_id) values ('{sessions[0]}','{users[0]}')")
    assert read()["ok"]
    sql("update command_private.pilots set enabled=false where slot=1")
    assert commit(0,0,created,True) == read() == denied
    sql("update command_private.pilots set enabled=true where slot=1")
    assert read()["ok"]
    sql("update command_private.pilots set open_until=now() where slot=1")
    assert commit(0,0,created,True) == conflict

    assert read()["ok"]
    assert commit(0,0,created,False) == conflict
    assert commit(0,0,{},True) == conflict
    assert commit(0,0,{**created,"extra":"a"*131072},True) == capacity
    # The worker normally rejects these. Check the independent SQL bounds.
    for field, count in [("rooms",3), ("sessions",5), ("reports",9)]:
        over = {**created, "state":{**created["state"],field:[{}]*count}}
        assert commit(0,0,over,True) == capacity
    # Two independent psql sessions both claim version zero. Only one wins.
    assert read(1)["version"] == 0
    ready = Barrier(2, timeout=10)
    def race(i):
        ready.wait()
        return commit(i,0,created,True)
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(race, (0,1)))
    assert responses.count(ok) == responses.count(conflict) == 1
    assert sql("select version, admissions from command_private.control") == "1|1"
    assert commit(0,0,created,True) == conflict
    print("Closed by default, revoke mid-turn, expired checkout, overlength and simultaneous admission passed")

    def physical():
        return int(sql("select sum(pg_total_relation_size(oid)) from pg_class "
                       "where relnamespace='command_private'::regnamespace and relkind='r'"))
    initial_bytes = physical()
    sql("update command_private.control set accepting=false")
    before = created
    verified = False
    for index, step in enumerate(fixture["steps"], 1):
        who = 0 if step["seat"] == "A" else 1
        result = read(who)
        assert result["version"] == index and not result["admit"]
        assert result["state"] == before
        moves = before["state"]["rooms"][0].get("game", {}).get("commands", [])
        if len(moves) == 15:
            node(REPLAY, {"saved":result["state"],"pending":fixture["pending"],"now":fixture["now"]})
            verified = True
        before = step["snapshot"]
        assert commit(who,index,before) == ok
    assert verified
    assert read()["state"] == before
    print("Admission disabled after creation. Already reserved seat joined. Recovered at reaction 15, finished 42 decisions.")
    print("Storage", sql("select json_build_object('commits',version,'logical_total',bytes_written,"
                         "'snapshot',octet_length(state::text),'stored_snapshot',pg_column_size(state)) "
                         "from command_private.control"), "physical before/after", initial_bytes, physical())

    sql("update command_private.control set accepting=true")
    assert read()["admit"]
    sql("update command_private.pilots set calls=1024 where slot=1")
    r = read()
    assert r["ok"] and not r["admit"] and not read(1)["admit"]
    assert commit(0,r["version"],created,True) == capacity
    assert commit(0,r["version"],before) == ok
    sql("update command_private.pilots set rate_start=now(), rate_calls=120 where slot=2")
    assert read(1) == {"ok": False, "error":"rate"}
    sql("update command_private.pilots set rate_start=now()-interval '61 seconds' where slot=2")
    assert read(1)["ok"]
    sql("update command_private.pilots set calls=2047 where slot=1")
    r = read()
    assert r["ok"] and not r["admit"]
    assert commit(0,r["version"],before) == ok
    assert read() == capacity
    sql("update command_private.pilots set enabled=false where slot=1")
    assert read(1)["admit"]
    sql("update command_private.control set bytes_written=67108864")
    r = read(1)
    assert r["ok"] and not r["admit"]
    assert commit(1,r["version"],before) == ok
    sql("update command_private.control set bytes_written=134217728")
    r = read(1)
    assert commit(1,r["version"],before) == capacity
    assert read(1)["state"] == before
    sql("update command_private.control set bytes_written=0, admissions=4")
    assert not read(1)["admit"]
    assert commit(1,r["version"],created,True) == capacity
    print("Rate, request, admission and cumulative write limits passed")


def main():
    if not __debug__:
        raise RuntimeError("Tests require Python assertions.")
    # No mount from disk, host socket, network or ports. Database dies with container.
    container = subprocess.check_output([
        "docker", "run", "--rm", "-d", "--network=none", "--tmpfs",
        "/var/lib/postgresql/data:rw,size=256m", "-e", "POSTGRES_HOST_AUTH_METHOD=trust",
        IMAGE, "-c", "listen_addresses="
    ], text=True).strip()
    try:
        for _ in range(60):
            if subprocess.call(["docker","exec",container,"pg_isready","-U","postgres"],
                               stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) == 0:
                # Wait out initialization's temporary server.
                if subprocess.call(["docker","exec",container,"sh","-c","test $(cat /proc/1/comm) = postgres"]) == 0:
                    break
            time.sleep(.5)
        else:
            raise TimeoutError("Local postgres did not start")
        exercise(container)
    finally:
        subprocess.run(["docker","rm","-f",container],check=True,stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
