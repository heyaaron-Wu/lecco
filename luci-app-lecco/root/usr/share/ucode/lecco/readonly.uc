'use strict';

// Private server module. No browser credentials, arbitrary RPC or shell helper.
const SUBJECT = 'lecco-readonly';
const SCHEMA = 'LECCO-READONLY-BRIDGE-1';
const READS = [['system', 'board'], ['system', 'info'], ['network.interface.wan', 'status']];

function sid_ok(s) { return type(s) == 'string' && match(s, /^[0-9a-f]{32}$/) && s != '00000000000000000000000000000000'; }
function object(v) { return type(v) == 'object'; }
function text(v) { return type(v) == 'string' && length(v) > 0 && length(v) <= 256 && !match(v, /[[:cntrl:]]/); }
function number(v) { return (type(v) == 'int' || type(v) == 'double') && v >= 0 && v == int(v) && v <= 9007199254740991; }
function need(ok) { if (!ok) die('SCHEMA'); }

function minimal_acl(acls) {
    if (!object(acls) || !object(acls['access-group']) || length(keys(acls['access-group'])) != 1 ||
        type(acls['access-group']['lecco-system-read']) != 'array' || length(acls['access-group']['lecco-system-read']) != 1 || acls['access-group']['lecco-system-read'][0] != 'read' || !object(acls.ubus)) return false;
    for (let scope in keys(acls)) if (scope != 'access-group' && scope != 'ubus') return false;
    let allowed = {'system':['board','info'],'network.interface.wan':['status'],'session':['access','destroy']};
    for (let obj, methods in acls.ubus) {
        if (!allowed[obj] || type(methods) != 'array') return false;
        for (let method in methods) if (index(allowed[obj],method) < 0) return false;
    }
    return true;
}

export function project(kind, raw) {
    need(object(raw));
    if (kind == 0) {
        need(text(raw.system) && text(raw.kernel) && text(raw.model) && object(raw.release) && text(raw.release.version));
        let release={version:raw.release.version};
        for(let key in ['target','arch'])if(text(raw.release[key]))release[key]=raw.release[key];
        return { system:raw.system, kernel:raw.kernel, model:raw.model, release };
    }
    if (kind == 1) {
        need(number(raw.uptime) && object(raw.memory) && number(raw.memory.total) && number(raw.memory.free));
        need(raw.memory.free <= raw.memory.total);
        let info = {uptime:raw.uptime, memory:{total:raw.memory.total,free:raw.memory.free}};
        if (raw.memory.available != null) { need(number(raw.memory.available) && raw.memory.available <= raw.memory.total); info.memory.available = raw.memory.available; }
        if (raw.load != null) { need(type(raw.load) == 'array' && length(raw.load) == 3); for (let v in raw.load) need(number(v) && v <= 4294967295); info.load = raw.load; }
        return info;
    }
    need(type(raw.up) == 'bool' && type(raw.available) == 'bool' && type(raw.pending) == 'bool' && text(raw.proto));
    let wan = {up:raw.up,available:raw.available,pending:raw.pending,proto:raw.proto};
    for (let k in ['device','l3_device']) if (raw[k] != null) { need(text(raw[k])); wan[k] = raw[k]; }
    return wan;
};

// The parent directory is private and the file is not installed by the IPK.
// lstat + descriptor stat + final lstat reject symlinks/replacements; this is
// not a claim of protection against a malicious administrator with root.
export function load_credential(fs) {
    const path = '/etc/lecco/readonly.secret';
    let dir = fs.lstat('/etc/lecco'), before = fs.lstat(path), fh;
    if (!dir || dir.type != 'directory' || dir.uid != 0 || (dir.mode & 0o7777) != 0o700 ||
        !before || before.type != 'file' || before.uid != 0 || before.nlink != 1 ||
        (before.mode & 0o7777) != 0o600 || before.size < 8 || before.size > 512) die('AUTH');
    try {
        fh = fs.open(path, 're');
        if (!fh) die('AUTH');
        let held = fs.stat('/proc/self/fd/' + fh.fileno());
        if (!held || held.inode != before.inode || held.uid != 0 || held.type != 'file' || (held.mode & 0o7777) != 0o600) die('AUTH');
        let password = fh.read(513), after = fs.lstat(path);
        if (type(password) != 'string' || length(password) != before.size || match(password, /[[:cntrl:]]/) ||
            !after || after.inode != before.inode || after.size != before.size || after.mtime != before.mtime || after.ctime != before.ctime || after.uid != 0 || (after.mode & 0o7777) != 0o600) die('AUTH');
        fh.close(); fh = null;
        return password;
    }
    catch (e) { if (fh) fh.close(); die('AUTH'); }
};

// Injectable I/O permits native ucode fault tests without adding production
// flags, test users, paths, credentials or alternate targets to the method.
export function create_bridge(io) {
    let busy = false, last_public = -5000;
    return function(request) {
        if (io.is_enabled && !io.is_enabled()) return {schema:SCHEMA,error:{code:'DISABLED'}};
        let args = request.args ?? {};
        for (let k in keys(args)) if (k != 'ubus_rpc_session' || io.public_gateway === true) return {schema:SCHEMA,error:{code:'PERMISSION'}};
        const caller = args.ubus_rpc_session;
        if (io.public_gateway !== true && !sid_ok(caller)) return {schema:SCHEMA,error:{code:'PERMISSION'}};
        if (busy) return {schema:SCHEMA,error:{code:'BUSY'}};
        let started;
        try { started = io.now(); if (!number(started)) die('CLOCK'); }
        catch (e) { return {schema:SCHEMA,error:{code:'BRIDGE_UNAVAILABLE'}}; }
        if (io.public_gateway === true && started - last_public < 5000) return {schema:SCHEMA,error:{code:'BUSY'}};
        if (io.public_gateway === true) last_public = started;
        busy = true;
        let calls = 0, owned = null, sample = {}, stopping = false, done = false, cleanup, active_pending = null;

        function finish(code) {
            if (done) return;
            done = true; busy = false;
            let output = code ? {schema:SCHEMA,error:{code:code}} : {schema:SCHEMA,subject:SUBJECT,data:sample,cleanup:'DESTROYED',calls:calls};
            if (length(sprintf('%J',output)) > 8192) output = {schema:SCHEMA,error:{code:'SCHEMA'}};
            // A disconnected browser never interrupts owned-session cleanup.
            try { request.reply(output); } catch (e) {}
            sample = null; owned = null; active_pending = null;
        }
        function invoke(obj, method, params, cb, cleaning) {
            if (done) return;
            if (stopping && !cleaning) return;
            if (!cleaning && io.is_enabled && !io.is_enabled()) { cleanup('DISABLED'); return; }
            if (calls >= 10) { finish('CLEANUP_FAILED'); return; }
            if (!cleaning && io.now() + 2000 > started + 15000) { cleanup('TIMEOUT'); return; }
            calls++;
            try {
                active_pending = io.bus.defer(obj, method, params, function(rc, reply) {
                    active_pending = null;
                    if (done) return;
                    try { cb(rc, reply); } catch (e) { if (cleaning) finish('CLEANUP_FAILED'); else cleanup('SCHEMA'); }
                });
                if (!active_pending) { if (cleaning) finish('CLEANUP_FAILED'); else cleanup('BRIDGE_UNAVAILABLE'); }
            }
            catch (e) { if (cleaning) finish('CLEANUP_FAILED'); else cleanup('BRIDGE_UNAVAILABLE'); }
        }
        cleanup = function(code) {
            if (done || stopping) return;
            stopping = true;
            if (!owned) { finish(code ?? 'AUTH'); return; }
            let sid = owned;
            invoke('session','destroy',{ubus_rpc_session:sid}, function(rc, reply) {
                if (rc != 0) { finish('CLEANUP_FAILED'); return; }
                invoke('session','access',{ubus_rpc_session:sid,scope:'ubus',object:'system',function:'board'}, function(rc2, revoked) {
                    // rpcd native status 4 or explicit false proves denial.
                    if (!(rc2 == 4 || (rc2 == 0 && object(revoked) && revoked.access == false))) { finish('CLEANUP_FAILED'); return; }
                    owned = null;
                    finish(io.now() > started + 20000 ? 'TIMEOUT' : code);
                }, true);
            }, true);
        };
        function read_next(index) {
            if (index == 3) { cleanup(null); return; }
            let pair = READS[index];
            invoke('session','access',{ubus_rpc_session:owned,scope:'ubus',object:pair[0],function:pair[1]}, function(rc, acl) {
                if (rc != 0 || !object(acl) || acl.access !== true) { cleanup('PERMISSION'); return; }
                // As in uhttpd's ubus gateway, real rpcd ACL authorization is
                // mandatory before dispatch over the trusted local bus.
                // No incoming LuCI/admin SID is used for a data operation.
                invoke(pair[0],pair[1],{ubus_rpc_session:owned}, function(rc2, raw) {
                    if (rc2 != 0) { cleanup(rc2 == 6 ? 'PERMISSION' : rc2 == 7 ? 'TIMEOUT' : 'BRIDGE_UNAVAILABLE'); return; }
                    sample[['board','info','wan'][index]] = project(index, raw);
                    read_next(index + 1);
                }, false);
            }, false);
        }

        // Only the internal local-bus public method skips navigation authorization.
        // It is NOT granted to anonymous /ubus, and accepts no caller arguments.
        function authenticate() {
            let password;
            try { password = io.read_secret(); } catch (e) { cleanup('AUTH'); return; }
            invoke('session','login',{username:SUBJECT,password:password,timeout:30}, function(rc2, login) {
                password = null;
                if (rc2 != 0 || !object(login) || !sid_ok(login.ubus_rpc_session) || login.ubus_rpc_session == caller) { cleanup('AUTH'); return; }
                owned = login.ubus_rpc_session;
                if (login.data?.username != SUBJECT) { cleanup('AUTH'); return; }
                if (!minimal_acl(login.acls)) { cleanup('PERMISSION'); return; }
                if (io.now() + 2000 > started + 15000) { cleanup('TIMEOUT'); return; }
                read_next(0);
            }, false);
            password = null;
        }
        if (io.public_gateway === true) authenticate();
        else invoke('session','access',{ubus_rpc_session:caller,scope:'ubus',object:'lecco.readonly',function:'overview'}, function(rc, navigation) {
            if (rc != 0 || !object(navigation) || navigation.access !== true) { cleanup('PERMISSION'); return; }
            authenticate();
        }, false);
        // rpcd in OpenWrt 23.05 accepts the first nested ubus deferred
        // resource. Its request object does not offer request.defer().
        return active_pending;
    };
};
