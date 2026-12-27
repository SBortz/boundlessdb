// Boundless DCB Event Store - Browser Bundle
// https://github.com/SBortz/boundless

var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// node_modules/sql.js/dist/sql-wasm-browser.js
var require_sql_wasm_browser = __commonJS({
  "node_modules/sql.js/dist/sql-wasm-browser.js"(exports, module) {
    var initSqlJsPromise = void 0;
    var initSqlJs2 = function(moduleConfig) {
      if (initSqlJsPromise) {
        return initSqlJsPromise;
      }
      initSqlJsPromise = new Promise(function(resolveModule, reject) {
        var Module = typeof moduleConfig !== "undefined" ? moduleConfig : {};
        var originalOnAbortFunction = Module["onAbort"];
        Module["onAbort"] = function(errorThatCausedAbort) {
          reject(new Error(errorThatCausedAbort));
          if (originalOnAbortFunction) {
            originalOnAbortFunction(errorThatCausedAbort);
          }
        };
        Module["postRun"] = Module["postRun"] || [];
        Module["postRun"].push(function() {
          resolveModule(Module);
        });
        module = void 0;
        var k;
        k || (k = typeof Module != "undefined" ? Module : {});
        var aa = !!globalThis.window, ba = !!globalThis.WorkerGlobalScope;
        k.onRuntimeInitialized = function() {
          function a(f, l) {
            switch (typeof l) {
              case "boolean":
                $b(f, l ? 1 : 0);
                break;
              case "number":
                ac(f, l);
                break;
              case "string":
                bc(f, l, -1, -1);
                break;
              case "object":
                if (null === l) eb(f);
                else if (null != l.length) {
                  var n = ca(l.length);
                  m.set(l, n);
                  cc(f, n, l.length, -1);
                  da(n);
                } else ra(f, "Wrong API use : tried to return a value of an unknown type (" + l + ").", -1);
                break;
              default:
                eb(f);
            }
          }
          function b(f, l) {
            for (var n = [], p = 0; p < f; p += 1) {
              var u = r(l + 4 * p, "i32"), v = dc(u);
              if (1 === v || 2 === v) u = ec(u);
              else if (3 === v) u = fc(u);
              else if (4 === v) {
                v = u;
                u = gc(v);
                v = hc(v);
                for (var K = new Uint8Array(u), I = 0; I < u; I += 1) K[I] = m[v + I];
                u = K;
              } else u = null;
              n.push(u);
            }
            return n;
          }
          function c(f, l) {
            this.Qa = f;
            this.db = l;
            this.Oa = 1;
            this.yb = [];
          }
          function d(f, l) {
            this.db = l;
            this.ob = ea(f);
            if (null === this.ob) throw Error("Unable to allocate memory for the SQL string");
            this.ub = this.ob;
            this.gb = this.Fb = null;
          }
          function e(f) {
            this.filename = "dbfile_" + (4294967295 * Math.random() >>> 0);
            if (null != f) {
              var l = this.filename, n = "/", p = l;
              n && (n = "string" == typeof n ? n : fa(n), p = l ? ha(n + "/" + l) : n);
              l = ia(true, true);
              p = ja(
                p,
                l
              );
              if (f) {
                if ("string" == typeof f) {
                  n = Array(f.length);
                  for (var u = 0, v = f.length; u < v; ++u) n[u] = f.charCodeAt(u);
                  f = n;
                }
                ka(p, l | 146);
                n = la(p, 577);
                ma(n, f, 0, f.length, 0);
                na(n);
                ka(p, l);
              }
            }
            this.handleError(q(this.filename, g));
            this.db = r(g, "i32");
            hb(this.db);
            this.pb = {};
            this.Sa = {};
          }
          var g = y(4), h = k.cwrap, q = h("sqlite3_open", "number", ["string", "number"]), w = h("sqlite3_close_v2", "number", ["number"]), t = h("sqlite3_exec", "number", ["number", "string", "number", "number", "number"]), x = h("sqlite3_changes", "number", ["number"]), D = h(
            "sqlite3_prepare_v2",
            "number",
            ["number", "string", "number", "number", "number"]
          ), ib = h("sqlite3_sql", "string", ["number"]), jc = h("sqlite3_normalized_sql", "string", ["number"]), jb = h("sqlite3_prepare_v2", "number", ["number", "number", "number", "number", "number"]), kc = h("sqlite3_bind_text", "number", ["number", "number", "number", "number", "number"]), kb = h("sqlite3_bind_blob", "number", ["number", "number", "number", "number", "number"]), lc = h("sqlite3_bind_double", "number", ["number", "number", "number"]), mc = h("sqlite3_bind_int", "number", [
            "number",
            "number",
            "number"
          ]), nc = h("sqlite3_bind_parameter_index", "number", ["number", "string"]), oc = h("sqlite3_step", "number", ["number"]), pc = h("sqlite3_errmsg", "string", ["number"]), qc = h("sqlite3_column_count", "number", ["number"]), rc = h("sqlite3_data_count", "number", ["number"]), sc = h("sqlite3_column_double", "number", ["number", "number"]), lb = h("sqlite3_column_text", "string", ["number", "number"]), tc = h("sqlite3_column_blob", "number", ["number", "number"]), uc = h("sqlite3_column_bytes", "number", ["number", "number"]), vc = h(
            "sqlite3_column_type",
            "number",
            ["number", "number"]
          ), wc = h("sqlite3_column_name", "string", ["number", "number"]), xc = h("sqlite3_reset", "number", ["number"]), yc = h("sqlite3_clear_bindings", "number", ["number"]), zc = h("sqlite3_finalize", "number", ["number"]), mb = h("sqlite3_create_function_v2", "number", "number string number number number number number number number".split(" ")), dc = h("sqlite3_value_type", "number", ["number"]), gc = h("sqlite3_value_bytes", "number", ["number"]), fc = h("sqlite3_value_text", "string", ["number"]), hc = h(
            "sqlite3_value_blob",
            "number",
            ["number"]
          ), ec = h("sqlite3_value_double", "number", ["number"]), ac = h("sqlite3_result_double", "", ["number", "number"]), eb = h("sqlite3_result_null", "", ["number"]), bc = h("sqlite3_result_text", "", ["number", "string", "number", "number"]), cc = h("sqlite3_result_blob", "", ["number", "number", "number", "number"]), $b = h("sqlite3_result_int", "", ["number", "number"]), ra = h("sqlite3_result_error", "", ["number", "string", "number"]), nb = h("sqlite3_aggregate_context", "number", ["number", "number"]), hb = h(
            "RegisterExtensionFunctions",
            "number",
            ["number"]
          ), ob = h("sqlite3_update_hook", "number", ["number", "number", "number"]);
          c.prototype.bind = function(f) {
            if (!this.Qa) throw "Statement closed";
            this.reset();
            return Array.isArray(f) ? this.Wb(f) : null != f && "object" === typeof f ? this.Xb(f) : true;
          };
          c.prototype.step = function() {
            if (!this.Qa) throw "Statement closed";
            this.Oa = 1;
            var f = oc(this.Qa);
            switch (f) {
              case 100:
                return true;
              case 101:
                return false;
              default:
                throw this.db.handleError(f);
            }
          };
          c.prototype.Pb = function(f) {
            null == f && (f = this.Oa, this.Oa += 1);
            return sc(this.Qa, f);
          };
          c.prototype.hc = function(f) {
            null == f && (f = this.Oa, this.Oa += 1);
            f = lb(this.Qa, f);
            if ("function" !== typeof BigInt) throw Error("BigInt is not supported");
            return BigInt(f);
          };
          c.prototype.mc = function(f) {
            null == f && (f = this.Oa, this.Oa += 1);
            return lb(this.Qa, f);
          };
          c.prototype.getBlob = function(f) {
            null == f && (f = this.Oa, this.Oa += 1);
            var l = uc(this.Qa, f);
            f = tc(this.Qa, f);
            for (var n = new Uint8Array(l), p = 0; p < l; p += 1) n[p] = m[f + p];
            return n;
          };
          c.prototype.get = function(f, l) {
            l = l || {};
            null != f && this.bind(f) && this.step();
            f = [];
            for (var n = rc(this.Qa), p = 0; p < n; p += 1) switch (vc(this.Qa, p)) {
              case 1:
                var u = l.useBigInt ? this.hc(p) : this.Pb(p);
                f.push(u);
                break;
              case 2:
                f.push(this.Pb(p));
                break;
              case 3:
                f.push(this.mc(p));
                break;
              case 4:
                f.push(this.getBlob(p));
                break;
              default:
                f.push(null);
            }
            return f;
          };
          c.prototype.Db = function() {
            for (var f = [], l = qc(this.Qa), n = 0; n < l; n += 1) f.push(wc(this.Qa, n));
            return f;
          };
          c.prototype.Ob = function(f, l) {
            f = this.get(f, l);
            l = this.Db();
            for (var n = {}, p = 0; p < l.length; p += 1) n[l[p]] = f[p];
            return n;
          };
          c.prototype.lc = function() {
            return ib(this.Qa);
          };
          c.prototype.ic = function() {
            return jc(this.Qa);
          };
          c.prototype.Jb = function(f) {
            null != f && this.bind(f);
            this.step();
            return this.reset();
          };
          c.prototype.Lb = function(f, l) {
            null == l && (l = this.Oa, this.Oa += 1);
            f = ea(f);
            this.yb.push(f);
            this.db.handleError(kc(this.Qa, l, f, -1, 0));
          };
          c.prototype.Vb = function(f, l) {
            null == l && (l = this.Oa, this.Oa += 1);
            var n = ca(f.length);
            m.set(f, n);
            this.yb.push(n);
            this.db.handleError(kb(this.Qa, l, n, f.length, 0));
          };
          c.prototype.Kb = function(f, l) {
            null == l && (l = this.Oa, this.Oa += 1);
            this.db.handleError((f === (f | 0) ? mc : lc)(
              this.Qa,
              l,
              f
            ));
          };
          c.prototype.Yb = function(f) {
            null == f && (f = this.Oa, this.Oa += 1);
            kb(this.Qa, f, 0, 0, 0);
          };
          c.prototype.Mb = function(f, l) {
            null == l && (l = this.Oa, this.Oa += 1);
            switch (typeof f) {
              case "string":
                this.Lb(f, l);
                return;
              case "number":
                this.Kb(f, l);
                return;
              case "bigint":
                this.Lb(f.toString(), l);
                return;
              case "boolean":
                this.Kb(f + 0, l);
                return;
              case "object":
                if (null === f) {
                  this.Yb(l);
                  return;
                }
                if (null != f.length) {
                  this.Vb(f, l);
                  return;
                }
            }
            throw "Wrong API use : tried to bind a value of an unknown type (" + f + ").";
          };
          c.prototype.Xb = function(f) {
            var l = this;
            Object.keys(f).forEach(function(n) {
              var p = nc(l.Qa, n);
              0 !== p && l.Mb(f[n], p);
            });
            return true;
          };
          c.prototype.Wb = function(f) {
            for (var l = 0; l < f.length; l += 1) this.Mb(f[l], l + 1);
            return true;
          };
          c.prototype.reset = function() {
            this.Cb();
            return 0 === yc(this.Qa) && 0 === xc(this.Qa);
          };
          c.prototype.Cb = function() {
            for (var f; void 0 !== (f = this.yb.pop()); ) da(f);
          };
          c.prototype.cb = function() {
            this.Cb();
            var f = 0 === zc(this.Qa);
            delete this.db.pb[this.Qa];
            this.Qa = 0;
            return f;
          };
          d.prototype.next = function() {
            if (null === this.ob) return { done: true };
            null !== this.gb && (this.gb.cb(), this.gb = null);
            if (!this.db.db) throw this.Ab(), Error("Database closed");
            var f = oa(), l = y(4);
            pa(g);
            pa(l);
            try {
              this.db.handleError(jb(this.db.db, this.ub, -1, g, l));
              this.ub = r(l, "i32");
              var n = r(g, "i32");
              if (0 === n) return this.Ab(), { done: true };
              this.gb = new c(n, this.db);
              this.db.pb[n] = this.gb;
              return { value: this.gb, done: false };
            } catch (p) {
              throw this.Fb = z(this.ub), this.Ab(), p;
            } finally {
              qa(f);
            }
          };
          d.prototype.Ab = function() {
            da(this.ob);
            this.ob = null;
          };
          d.prototype.jc = function() {
            return null !== this.Fb ? this.Fb : z(this.ub);
          };
          "function" === typeof Symbol && "symbol" === typeof Symbol.iterator && (d.prototype[Symbol.iterator] = function() {
            return this;
          });
          e.prototype.Jb = function(f, l) {
            if (!this.db) throw "Database closed";
            if (l) {
              f = this.Gb(f, l);
              try {
                f.step();
              } finally {
                f.cb();
              }
            } else this.handleError(t(this.db, f, 0, 0, g));
            return this;
          };
          e.prototype.exec = function(f, l, n) {
            if (!this.db) throw "Database closed";
            var p = null, u = null, v = null;
            try {
              v = u = ea(f);
              var K = y(4);
              for (f = []; 0 !== r(v, "i8"); ) {
                pa(g);
                pa(K);
                this.handleError(jb(this.db, v, -1, g, K));
                var I = r(g, "i32");
                v = r(
                  K,
                  "i32"
                );
                if (0 !== I) {
                  var H = null;
                  p = new c(I, this);
                  for (null != l && p.bind(l); p.step(); ) null === H && (H = { columns: p.Db(), values: [] }, f.push(H)), H.values.push(p.get(null, n));
                  p.cb();
                }
              }
              return f;
            } catch (L) {
              throw p && p.cb(), L;
            } finally {
              u && da(u);
            }
          };
          e.prototype.ec = function(f, l, n, p, u) {
            "function" === typeof l && (p = n, n = l, l = void 0);
            f = this.Gb(f, l);
            try {
              for (; f.step(); ) n(f.Ob(null, u));
            } finally {
              f.cb();
            }
            if ("function" === typeof p) return p();
          };
          e.prototype.Gb = function(f, l) {
            pa(g);
            this.handleError(D(this.db, f, -1, g, 0));
            f = r(g, "i32");
            if (0 === f) throw "Nothing to prepare";
            var n = new c(f, this);
            null != l && n.bind(l);
            return this.pb[f] = n;
          };
          e.prototype.pc = function(f) {
            return new d(f, this);
          };
          e.prototype.fc = function() {
            Object.values(this.pb).forEach(function(l) {
              l.cb();
            });
            Object.values(this.Sa).forEach(A);
            this.Sa = {};
            this.handleError(w(this.db));
            var f = sa(this.filename);
            this.handleError(q(this.filename, g));
            this.db = r(g, "i32");
            hb(this.db);
            return f;
          };
          e.prototype.close = function() {
            null !== this.db && (Object.values(this.pb).forEach(function(f) {
              f.cb();
            }), Object.values(this.Sa).forEach(A), this.Sa = {}, this.fb && (A(this.fb), this.fb = void 0), this.handleError(w(this.db)), ta("/" + this.filename), this.db = null);
          };
          e.prototype.handleError = function(f) {
            if (0 === f) return null;
            f = pc(this.db);
            throw Error(f);
          };
          e.prototype.kc = function() {
            return x(this.db);
          };
          e.prototype.bc = function(f, l) {
            Object.prototype.hasOwnProperty.call(this.Sa, f) && (A(this.Sa[f]), delete this.Sa[f]);
            var n = ua(function(p, u, v) {
              u = b(u, v);
              try {
                var K = l.apply(null, u);
              } catch (I) {
                ra(p, I, -1);
                return;
              }
              a(p, K);
            }, "viii");
            this.Sa[f] = n;
            this.handleError(mb(
              this.db,
              f,
              l.length,
              1,
              0,
              n,
              0,
              0,
              0
            ));
            return this;
          };
          e.prototype.ac = function(f, l) {
            var n = l.init || function() {
              return null;
            }, p = l.finalize || function(H) {
              return H;
            }, u = l.step;
            if (!u) throw "An aggregate function must have a step function in " + f;
            var v = {};
            Object.hasOwnProperty.call(this.Sa, f) && (A(this.Sa[f]), delete this.Sa[f]);
            l = f + "__finalize";
            Object.hasOwnProperty.call(this.Sa, l) && (A(this.Sa[l]), delete this.Sa[l]);
            var K = ua(function(H, L, Ka) {
              var V = nb(H, 1);
              Object.hasOwnProperty.call(v, V) || (v[V] = n());
              L = b(L, Ka);
              L = [v[V]].concat(L);
              try {
                v[V] = u.apply(
                  null,
                  L
                );
              } catch (Bc) {
                delete v[V], ra(H, Bc, -1);
              }
            }, "viii"), I = ua(function(H) {
              var L = nb(H, 1);
              try {
                var Ka = p(v[L]);
              } catch (V) {
                delete v[L];
                ra(H, V, -1);
                return;
              }
              a(H, Ka);
              delete v[L];
            }, "vi");
            this.Sa[f] = K;
            this.Sa[l] = I;
            this.handleError(mb(this.db, f, u.length - 1, 1, 0, 0, K, I, 0));
            return this;
          };
          e.prototype.vc = function(f) {
            this.fb && (ob(this.db, 0, 0), A(this.fb), this.fb = void 0);
            if (!f) return this;
            this.fb = ua(function(l, n, p, u, v) {
              switch (n) {
                case 18:
                  l = "insert";
                  break;
                case 23:
                  l = "update";
                  break;
                case 9:
                  l = "delete";
                  break;
                default:
                  throw "unknown operationCode in updateHook callback: " + n;
              }
              p = z(p);
              u = z(u);
              if (v > Number.MAX_SAFE_INTEGER) throw "rowId too big to fit inside a Number";
              f(l, p, u, Number(v));
            }, "viiiij");
            ob(this.db, this.fb, 0);
            return this;
          };
          c.prototype.bind = c.prototype.bind;
          c.prototype.step = c.prototype.step;
          c.prototype.get = c.prototype.get;
          c.prototype.getColumnNames = c.prototype.Db;
          c.prototype.getAsObject = c.prototype.Ob;
          c.prototype.getSQL = c.prototype.lc;
          c.prototype.getNormalizedSQL = c.prototype.ic;
          c.prototype.run = c.prototype.Jb;
          c.prototype.reset = c.prototype.reset;
          c.prototype.freemem = c.prototype.Cb;
          c.prototype.free = c.prototype.cb;
          d.prototype.next = d.prototype.next;
          d.prototype.getRemainingSQL = d.prototype.jc;
          e.prototype.run = e.prototype.Jb;
          e.prototype.exec = e.prototype.exec;
          e.prototype.each = e.prototype.ec;
          e.prototype.prepare = e.prototype.Gb;
          e.prototype.iterateStatements = e.prototype.pc;
          e.prototype["export"] = e.prototype.fc;
          e.prototype.close = e.prototype.close;
          e.prototype.handleError = e.prototype.handleError;
          e.prototype.getRowsModified = e.prototype.kc;
          e.prototype.create_function = e.prototype.bc;
          e.prototype.create_aggregate = e.prototype.ac;
          e.prototype.updateHook = e.prototype.vc;
          k.Database = e;
        };
        var va = "./this.program", wa = globalThis.document?.currentScript?.src;
        ba && (wa = self.location.href);
        var xa = "", ya, za;
        if (aa || ba) {
          try {
            xa = new URL(".", wa).href;
          } catch {
          }
          ba && (za = (a) => {
            var b = new XMLHttpRequest();
            b.open("GET", a, false);
            b.responseType = "arraybuffer";
            b.send(null);
            return new Uint8Array(b.response);
          });
          ya = async (a) => {
            a = await fetch(a, { credentials: "same-origin" });
            if (a.ok) return a.arrayBuffer();
            throw Error(a.status + " : " + a.url);
          };
        }
        var Aa = console.log.bind(console), B = console.error.bind(console), Ba, Ca = false, Da, m, C, Ea, E, F, Fa, Ga, G;
        function Ha() {
          var a = Ia.buffer;
          m = new Int8Array(a);
          Ea = new Int16Array(a);
          C = new Uint8Array(a);
          new Uint16Array(a);
          E = new Int32Array(a);
          F = new Uint32Array(a);
          Fa = new Float32Array(a);
          Ga = new Float64Array(a);
          G = new BigInt64Array(a);
          new BigUint64Array(a);
        }
        function Ja(a) {
          k.onAbort?.(a);
          a = "Aborted(" + a + ")";
          B(a);
          Ca = true;
          throw new WebAssembly.RuntimeError(a + ". Build with -sASSERTIONS for more info.");
        }
        var La;
        async function Ma(a) {
          if (!Ba) try {
            var b = await ya(a);
            return new Uint8Array(b);
          } catch {
          }
          if (a == La && Ba) a = new Uint8Array(Ba);
          else if (za) a = za(a);
          else throw "both async and sync fetching of the wasm failed";
          return a;
        }
        async function Na(a, b) {
          try {
            var c = await Ma(a);
            return await WebAssembly.instantiate(c, b);
          } catch (d) {
            B(`failed to asynchronously prepare wasm: ${d}`), Ja(d);
          }
        }
        async function Oa(a) {
          var b = La;
          if (!Ba) try {
            var c = fetch(b, { credentials: "same-origin" });
            return await WebAssembly.instantiateStreaming(c, a);
          } catch (d) {
            B(`wasm streaming compile failed: ${d}`), B("falling back to ArrayBuffer instantiation");
          }
          return Na(b, a);
        }
        class Pa {
          constructor(a) {
            __publicField(this, "name", "ExitStatus");
            this.message = `Program terminated with exit(${a})`;
            this.status = a;
          }
        }
        var Qa = (a) => {
          for (; 0 < a.length; ) a.shift()(k);
        }, Ra = [], Sa = [], Ta = () => {
          var a = k.preRun.shift();
          Sa.push(a);
        }, J = 0, Ua = null;
        function r(a, b = "i8") {
          b.endsWith("*") && (b = "*");
          switch (b) {
            case "i1":
              return m[a];
            case "i8":
              return m[a];
            case "i16":
              return Ea[a >> 1];
            case "i32":
              return E[a >> 2];
            case "i64":
              return G[a >> 3];
            case "float":
              return Fa[a >> 2];
            case "double":
              return Ga[a >> 3];
            case "*":
              return F[a >> 2];
            default:
              Ja(`invalid type for getValue: ${b}`);
          }
        }
        var Va = true;
        function pa(a) {
          var b = "i32";
          b.endsWith("*") && (b = "*");
          switch (b) {
            case "i1":
              m[a] = 0;
              break;
            case "i8":
              m[a] = 0;
              break;
            case "i16":
              Ea[a >> 1] = 0;
              break;
            case "i32":
              E[a >> 2] = 0;
              break;
            case "i64":
              G[a >> 3] = BigInt(0);
              break;
            case "float":
              Fa[a >> 2] = 0;
              break;
            case "double":
              Ga[a >> 3] = 0;
              break;
            case "*":
              F[a >> 2] = 0;
              break;
            default:
              Ja(`invalid type for setValue: ${b}`);
          }
        }
        var Wa = new TextDecoder(), Xa = (a, b, c, d) => {
          c = b + c;
          if (d) return c;
          for (; a[b] && !(b >= c); ) ++b;
          return b;
        }, z = (a, b, c) => a ? Wa.decode(C.subarray(a, Xa(C, a, b, c))) : "", Ya = (a, b) => {
          for (var c = 0, d = a.length - 1; 0 <= d; d--) {
            var e = a[d];
            "." === e ? a.splice(d, 1) : ".." === e ? (a.splice(d, 1), c++) : c && (a.splice(d, 1), c--);
          }
          if (b) for (; c; c--) a.unshift("..");
          return a;
        }, ha = (a) => {
          var b = "/" === a.charAt(0), c = "/" === a.slice(-1);
          (a = Ya(a.split("/").filter((d) => !!d), !b).join("/")) || b || (a = ".");
          a && c && (a += "/");
          return (b ? "/" : "") + a;
        }, Za = (a) => {
          var b = /^(\/?|)([\s\S]*?)((?:\.{1,2}|[^\/]+?|)(\.[^.\/]*|))(?:[\/]*)$/.exec(a).slice(1);
          a = b[0];
          b = b[1];
          if (!a && !b) return ".";
          b && (b = b.slice(0, -1));
          return a + b;
        }, $a = (a) => a && a.match(/([^\/]+|\/)\/*$/)[1], ab = () => (a) => crypto.getRandomValues(a), bb = (a) => {
          (bb = ab())(a);
        }, cb = (...a) => {
          for (var b = "", c = false, d = a.length - 1; -1 <= d && !c; d--) {
            c = 0 <= d ? a[d] : "/";
            if ("string" != typeof c) throw new TypeError("Arguments to path.resolve must be strings");
            if (!c) return "";
            b = c + "/" + b;
            c = "/" === c.charAt(0);
          }
          b = Ya(b.split("/").filter((e) => !!e), !c).join("/");
          return (c ? "/" : "") + b || ".";
        }, db = (a) => {
          var b = Xa(a, 0);
          return Wa.decode(a.buffer ? a.subarray(0, b) : new Uint8Array(a.slice(0, b)));
        }, fb = [], gb = (a) => {
          for (var b = 0, c = 0; c < a.length; ++c) {
            var d = a.charCodeAt(c);
            127 >= d ? b++ : 2047 >= d ? b += 2 : 55296 <= d && 57343 >= d ? (b += 4, ++c) : b += 3;
          }
          return b;
        }, M = (a, b, c, d) => {
          if (!(0 < d)) return 0;
          var e = c;
          d = c + d - 1;
          for (var g = 0; g < a.length; ++g) {
            var h = a.codePointAt(g);
            if (127 >= h) {
              if (c >= d) break;
              b[c++] = h;
            } else if (2047 >= h) {
              if (c + 1 >= d) break;
              b[c++] = 192 | h >> 6;
              b[c++] = 128 | h & 63;
            } else if (65535 >= h) {
              if (c + 2 >= d) break;
              b[c++] = 224 | h >> 12;
              b[c++] = 128 | h >> 6 & 63;
              b[c++] = 128 | h & 63;
            } else {
              if (c + 3 >= d) break;
              b[c++] = 240 | h >> 18;
              b[c++] = 128 | h >> 12 & 63;
              b[c++] = 128 | h >> 6 & 63;
              b[c++] = 128 | h & 63;
              g++;
            }
          }
          b[c] = 0;
          return c - e;
        }, pb = [];
        function qb(a, b) {
          pb[a] = { input: [], output: [], kb: b };
          rb(a, sb);
        }
        var sb = { open(a) {
          var b = pb[a.node.nb];
          if (!b) throw new N(43);
          a.Va = b;
          a.seekable = false;
        }, close(a) {
          a.Va.kb.lb(a.Va);
        }, lb(a) {
          a.Va.kb.lb(a.Va);
        }, read(a, b, c, d) {
          if (!a.Va || !a.Va.kb.Qb) throw new N(60);
          for (var e = 0, g = 0; g < d; g++) {
            try {
              var h = a.Va.kb.Qb(a.Va);
            } catch (q) {
              throw new N(29);
            }
            if (void 0 === h && 0 === e) throw new N(6);
            if (null === h || void 0 === h) break;
            e++;
            b[c + g] = h;
          }
          e && (a.node.$a = Date.now());
          return e;
        }, write(a, b, c, d) {
          if (!a.Va || !a.Va.kb.Hb) throw new N(60);
          try {
            for (var e = 0; e < d; e++) a.Va.kb.Hb(a.Va, b[c + e]);
          } catch (g) {
            throw new N(29);
          }
          d && (a.node.Ua = a.node.Ta = Date.now());
          return e;
        } }, tb = { Qb() {
          a: {
            if (!fb.length) {
              var a = null;
              globalThis.window?.prompt && (a = window.prompt("Input: "), null !== a && (a += "\n"));
              if (!a) {
                var b = null;
                break a;
              }
              b = Array(gb(a) + 1);
              a = M(a, b, 0, b.length);
              b.length = a;
              fb = b;
            }
            b = fb.shift();
          }
          return b;
        }, Hb(a, b) {
          null === b || 10 === b ? (Aa(db(a.output)), a.output = []) : 0 != b && a.output.push(b);
        }, lb(a) {
          0 < a.output?.length && (Aa(db(a.output)), a.output = []);
        }, Dc() {
          return { yc: 25856, Ac: 5, xc: 191, zc: 35387, wc: [
            3,
            28,
            127,
            21,
            4,
            0,
            1,
            0,
            17,
            19,
            26,
            0,
            18,
            15,
            23,
            22,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0
          ] };
        }, Ec() {
          return 0;
        }, Fc() {
          return [24, 80];
        } }, ub = { Hb(a, b) {
          null === b || 10 === b ? (B(db(a.output)), a.output = []) : 0 != b && a.output.push(b);
        }, lb(a) {
          0 < a.output?.length && (B(db(a.output)), a.output = []);
        } }, O = { Za: null, ab() {
          return O.createNode(null, "/", 16895, 0);
        }, createNode(a, b, c, d) {
          if (24576 === (c & 61440) || 4096 === (c & 61440)) throw new N(63);
          O.Za || (O.Za = { dir: { node: { Wa: O.La.Wa, Xa: O.La.Xa, mb: O.La.mb, rb: O.La.rb, Tb: O.La.Tb, xb: O.La.xb, vb: O.La.vb, Ib: O.La.Ib, wb: O.La.wb }, stream: { Ya: O.Ma.Ya } }, file: {
            node: { Wa: O.La.Wa, Xa: O.La.Xa },
            stream: { Ya: O.Ma.Ya, read: O.Ma.read, write: O.Ma.write, sb: O.Ma.sb, tb: O.Ma.tb }
          }, link: { node: { Wa: O.La.Wa, Xa: O.La.Xa, eb: O.La.eb }, stream: {} }, Nb: { node: { Wa: O.La.Wa, Xa: O.La.Xa }, stream: vb } });
          c = wb(a, b, c, d);
          P(c.mode) ? (c.La = O.Za.dir.node, c.Ma = O.Za.dir.stream, c.Na = {}) : 32768 === (c.mode & 61440) ? (c.La = O.Za.file.node, c.Ma = O.Za.file.stream, c.Ra = 0, c.Na = null) : 40960 === (c.mode & 61440) ? (c.La = O.Za.link.node, c.Ma = O.Za.link.stream) : 8192 === (c.mode & 61440) && (c.La = O.Za.Nb.node, c.Ma = O.Za.Nb.stream);
          c.$a = c.Ua = c.Ta = Date.now();
          a && (a.Na[b] = c, a.$a = a.Ua = a.Ta = c.$a);
          return c;
        }, Cc(a) {
          return a.Na ? a.Na.subarray ? a.Na.subarray(0, a.Ra) : new Uint8Array(a.Na) : new Uint8Array(0);
        }, La: { Wa(a) {
          var b = {};
          b.cc = 8192 === (a.mode & 61440) ? a.id : 1;
          b.oc = a.id;
          b.mode = a.mode;
          b.rc = 1;
          b.uid = 0;
          b.nc = 0;
          b.nb = a.nb;
          P(a.mode) ? b.size = 4096 : 32768 === (a.mode & 61440) ? b.size = a.Ra : 40960 === (a.mode & 61440) ? b.size = a.link.length : b.size = 0;
          b.$a = new Date(a.$a);
          b.Ua = new Date(a.Ua);
          b.Ta = new Date(a.Ta);
          b.Zb = 4096;
          b.$b = Math.ceil(b.size / b.Zb);
          return b;
        }, Xa(a, b) {
          for (var c of ["mode", "atime", "mtime", "ctime"]) null != b[c] && (a[c] = b[c]);
          void 0 !== b.size && (b = b.size, a.Ra != b && (0 == b ? (a.Na = null, a.Ra = 0) : (c = a.Na, a.Na = new Uint8Array(b), c && a.Na.set(c.subarray(0, Math.min(b, a.Ra))), a.Ra = b)));
        }, mb() {
          O.zb || (O.zb = new N(44), O.zb.stack = "<generic error, no stack>");
          throw O.zb;
        }, rb(a, b, c, d) {
          return O.createNode(a, b, c, d);
        }, Tb(a, b, c) {
          try {
            var d = Q(b, c);
          } catch (g) {
          }
          if (d) {
            if (P(a.mode)) for (var e in d.Na) throw new N(55);
            xb(d);
          }
          delete a.parent.Na[a.name];
          b.Na[c] = a;
          a.name = c;
          b.Ta = b.Ua = a.parent.Ta = a.parent.Ua = Date.now();
        }, xb(a, b) {
          delete a.Na[b];
          a.Ta = a.Ua = Date.now();
        }, vb(a, b) {
          var c = Q(a, b), d;
          for (d in c.Na) throw new N(55);
          delete a.Na[b];
          a.Ta = a.Ua = Date.now();
        }, Ib(a) {
          return [".", "..", ...Object.keys(a.Na)];
        }, wb(a, b, c) {
          a = O.createNode(a, b, 41471, 0);
          a.link = c;
          return a;
        }, eb(a) {
          if (40960 !== (a.mode & 61440)) throw new N(28);
          return a.link;
        } }, Ma: { read(a, b, c, d, e) {
          var g = a.node.Na;
          if (e >= a.node.Ra) return 0;
          a = Math.min(a.node.Ra - e, d);
          if (8 < a && g.subarray) b.set(g.subarray(e, e + a), c);
          else for (d = 0; d < a; d++) b[c + d] = g[e + d];
          return a;
        }, write(a, b, c, d, e, g) {
          b.buffer === m.buffer && (g = false);
          if (!d) return 0;
          a = a.node;
          a.Ua = a.Ta = Date.now();
          if (b.subarray && (!a.Na || a.Na.subarray)) {
            if (g) return a.Na = b.subarray(c, c + d), a.Ra = d;
            if (0 === a.Ra && 0 === e) return a.Na = b.slice(c, c + d), a.Ra = d;
            if (e + d <= a.Ra) return a.Na.set(b.subarray(c, c + d), e), d;
          }
          g = e + d;
          var h = a.Na ? a.Na.length : 0;
          h >= g || (g = Math.max(g, h * (1048576 > h ? 2 : 1.125) >>> 0), 0 != h && (g = Math.max(g, 256)), h = a.Na, a.Na = new Uint8Array(g), 0 < a.Ra && a.Na.set(h.subarray(0, a.Ra), 0));
          if (a.Na.subarray && b.subarray) a.Na.set(b.subarray(c, c + d), e);
          else for (g = 0; g < d; g++) a.Na[e + g] = b[c + g];
          a.Ra = Math.max(
            a.Ra,
            e + d
          );
          return d;
        }, Ya(a, b, c) {
          1 === c ? b += a.position : 2 === c && 32768 === (a.node.mode & 61440) && (b += a.node.Ra);
          if (0 > b) throw new N(28);
          return b;
        }, sb(a, b, c, d, e) {
          if (32768 !== (a.node.mode & 61440)) throw new N(43);
          a = a.node.Na;
          if (e & 2 || !a || a.buffer !== m.buffer) {
            e = true;
            d = 65536 * Math.ceil(b / 65536);
            var g = yb(65536, d);
            g && C.fill(0, g, g + d);
            d = g;
            if (!d) throw new N(48);
            if (a) {
              if (0 < c || c + b < a.length) a.subarray ? a = a.subarray(c, c + b) : a = Array.prototype.slice.call(a, c, c + b);
              m.set(a, d);
            }
          } else e = false, d = a.byteOffset;
          return { tc: d, Ub: e };
        }, tb(a, b, c, d) {
          O.Ma.write(
            a,
            b,
            0,
            d,
            c,
            false
          );
          return 0;
        } } }, ia = (a, b) => {
          var c = 0;
          a && (c |= 365);
          b && (c |= 146);
          return c;
        }, zb = null, Ab = {}, Bb = [], Cb = 1, R = null, Db = false, Eb = true, N = class {
          constructor(a) {
            __publicField(this, "name", "ErrnoError");
            this.Pa = a;
          }
        }, Fb = class {
          constructor() {
            __publicField(this, "qb", {});
            __publicField(this, "node", null);
          }
          get flags() {
            return this.qb.flags;
          }
          set flags(a) {
            this.qb.flags = a;
          }
          get position() {
            return this.qb.position;
          }
          set position(a) {
            this.qb.position = a;
          }
        }, Gb = class {
          constructor(a, b, c, d) {
            __publicField(this, "La", {});
            __publicField(this, "Ma", {});
            __publicField(this, "ib", null);
            a || (a = this);
            this.parent = a;
            this.ab = a.ab;
            this.id = Cb++;
            this.name = b;
            this.mode = c;
            this.nb = d;
            this.$a = this.Ua = this.Ta = Date.now();
          }
          get read() {
            return 365 === (this.mode & 365);
          }
          set read(a) {
            a ? this.mode |= 365 : this.mode &= -366;
          }
          get write() {
            return 146 === (this.mode & 146);
          }
          set write(a) {
            a ? this.mode |= 146 : this.mode &= -147;
          }
        };
        function S(a, b = {}) {
          if (!a) throw new N(44);
          b.Bb ?? (b.Bb = true);
          "/" === a.charAt(0) || (a = "//" + a);
          var c = 0;
          a: for (; 40 > c; c++) {
            a = a.split("/").filter((q) => !!q);
            for (var d = zb, e = "/", g = 0; g < a.length; g++) {
              var h = g === a.length - 1;
              if (h && b.parent) break;
              if ("." !== a[g]) if (".." === a[g]) if (e = Za(e), d === d.parent) {
                a = e + "/" + a.slice(g + 1).join("/");
                c--;
                continue a;
              } else d = d.parent;
              else {
                e = ha(e + "/" + a[g]);
                try {
                  d = Q(d, a[g]);
                } catch (q) {
                  if (44 === q?.Pa && h && b.sc) return { path: e };
                  throw q;
                }
                !d.ib || h && !b.Bb || (d = d.ib.root);
                if (40960 === (d.mode & 61440) && (!h || b.hb)) {
                  if (!d.La.eb) throw new N(52);
                  d = d.La.eb(d);
                  "/" === d.charAt(0) || (d = Za(e) + "/" + d);
                  a = d + "/" + a.slice(g + 1).join("/");
                  continue a;
                }
              }
            }
            return { path: e, node: d };
          }
          throw new N(32);
        }
        function fa(a) {
          for (var b; ; ) {
            if (a === a.parent) return a = a.ab.Sb, b ? "/" !== a[a.length - 1] ? `${a}/${b}` : a + b : a;
            b = b ? `${a.name}/${b}` : a.name;
            a = a.parent;
          }
        }
        function Hb(a, b) {
          for (var c = 0, d = 0; d < b.length; d++) c = (c << 5) - c + b.charCodeAt(d) | 0;
          return (a + c >>> 0) % R.length;
        }
        function xb(a) {
          var b = Hb(a.parent.id, a.name);
          if (R[b] === a) R[b] = a.jb;
          else for (b = R[b]; b; ) {
            if (b.jb === a) {
              b.jb = a.jb;
              break;
            }
            b = b.jb;
          }
        }
        function Q(a, b) {
          var c = P(a.mode) ? (c = Ib(a, "x")) ? c : a.La.mb ? 0 : 2 : 54;
          if (c) throw new N(c);
          for (c = R[Hb(a.id, b)]; c; c = c.jb) {
            var d = c.name;
            if (c.parent.id === a.id && d === b) return c;
          }
          return a.La.mb(a, b);
        }
        function wb(a, b, c, d) {
          a = new Gb(a, b, c, d);
          b = Hb(a.parent.id, a.name);
          a.jb = R[b];
          return R[b] = a;
        }
        function P(a) {
          return 16384 === (a & 61440);
        }
        function Ib(a, b) {
          return Eb ? 0 : b.includes("r") && !(a.mode & 292) || b.includes("w") && !(a.mode & 146) || b.includes("x") && !(a.mode & 73) ? 2 : 0;
        }
        function Jb(a, b) {
          if (!P(a.mode)) return 54;
          try {
            return Q(a, b), 20;
          } catch (c) {
          }
          return Ib(a, "wx");
        }
        function Kb(a, b, c) {
          try {
            var d = Q(a, b);
          } catch (e) {
            return e.Pa;
          }
          if (a = Ib(a, "wx")) return a;
          if (c) {
            if (!P(d.mode)) return 54;
            if (d === d.parent || "/" === fa(d)) return 10;
          } else if (P(d.mode)) return 31;
          return 0;
        }
        function Lb(a) {
          if (!a) throw new N(63);
          return a;
        }
        function T(a) {
          a = Bb[a];
          if (!a) throw new N(8);
          return a;
        }
        function Mb(a, b = -1) {
          a = Object.assign(new Fb(), a);
          if (-1 == b) a: {
            for (b = 0; 4096 >= b; b++) if (!Bb[b]) break a;
            throw new N(33);
          }
          a.bb = b;
          return Bb[b] = a;
        }
        function Nb(a, b = -1) {
          a = Mb(a, b);
          a.Ma?.Bc?.(a);
          return a;
        }
        function Ob(a, b, c) {
          var d = a?.Ma.Xa;
          a = d ? a : b;
          d ?? (d = b.La.Xa);
          Lb(d);
          d(a, c);
        }
        var vb = { open(a) {
          a.Ma = Ab[a.node.nb].Ma;
          a.Ma.open?.(a);
        }, Ya() {
          throw new N(70);
        } };
        function rb(a, b) {
          Ab[a] = { Ma: b };
        }
        function Pb(a, b) {
          var c = "/" === b;
          if (c && zb) throw new N(10);
          if (!c && b) {
            var d = S(b, { Bb: false });
            b = d.path;
            d = d.node;
            if (d.ib) throw new N(10);
            if (!P(d.mode)) throw new N(54);
          }
          b = { type: a, Gc: {}, Sb: b, qc: [] };
          a = a.ab(b);
          a.ab = b;
          b.root = a;
          c ? zb = a : d && (d.ib = b, d.ab && d.ab.qc.push(b));
        }
        function Qb(a, b, c) {
          var d = S(a, { parent: true }).node;
          a = $a(a);
          if (!a) throw new N(28);
          if ("." === a || ".." === a) throw new N(20);
          var e = Jb(d, a);
          if (e) throw new N(e);
          if (!d.La.rb) throw new N(63);
          return d.La.rb(d, a, b, c);
        }
        function ja(a, b = 438) {
          return Qb(a, b & 4095 | 32768, 0);
        }
        function U(a, b = 511) {
          return Qb(a, b & 1023 | 16384, 0);
        }
        function Rb(a, b, c) {
          "undefined" == typeof c && (c = b, b = 438);
          Qb(a, b | 8192, c);
        }
        function Sb(a, b) {
          if (!cb(a)) throw new N(44);
          var c = S(b, { parent: true }).node;
          if (!c) throw new N(44);
          b = $a(b);
          var d = Jb(c, b);
          if (d) throw new N(d);
          if (!c.La.wb) throw new N(63);
          c.La.wb(c, b, a);
        }
        function Tb(a) {
          var b = S(a, { parent: true }).node;
          a = $a(a);
          var c = Q(b, a), d = Kb(b, a, true);
          if (d) throw new N(d);
          if (!b.La.vb) throw new N(63);
          if (c.ib) throw new N(10);
          b.La.vb(b, a);
          xb(c);
        }
        function ta(a) {
          var b = S(a, { parent: true }).node;
          if (!b) throw new N(44);
          a = $a(a);
          var c = Q(b, a), d = Kb(b, a, false);
          if (d) throw new N(d);
          if (!b.La.xb) throw new N(63);
          if (c.ib) throw new N(10);
          b.La.xb(b, a);
          xb(c);
        }
        function Ub(a, b) {
          a = S(a, { hb: !b }).node;
          return Lb(a.La.Wa)(a);
        }
        function Vb(a, b, c, d) {
          Ob(a, b, { mode: c & 4095 | b.mode & -4096, Ta: Date.now(), dc: d });
        }
        function ka(a, b) {
          a = "string" == typeof a ? S(a, { hb: true }).node : a;
          Vb(null, a, b);
        }
        function Wb(a, b, c) {
          if (P(b.mode)) throw new N(31);
          if (32768 !== (b.mode & 61440)) throw new N(28);
          var d = Ib(b, "w");
          if (d) throw new N(d);
          Ob(a, b, { size: c, timestamp: Date.now() });
        }
        function la(a, b, c = 438) {
          if ("" === a) throw new N(44);
          if ("string" == typeof b) {
            var d = { r: 0, "r+": 2, w: 577, "w+": 578, a: 1089, "a+": 1090 }[b];
            if ("undefined" == typeof d) throw Error(`Unknown file open mode: ${b}`);
            b = d;
          }
          c = b & 64 ? c & 4095 | 32768 : 0;
          if ("object" == typeof a) d = a;
          else {
            var e = a.endsWith("/");
            var g = S(a, { hb: !(b & 131072), sc: true });
            d = g.node;
            a = g.path;
          }
          g = false;
          if (b & 64) if (d) {
            if (b & 128) throw new N(20);
          } else {
            if (e) throw new N(31);
            d = Qb(a, c | 511, 0);
            g = true;
          }
          if (!d) throw new N(44);
          8192 === (d.mode & 61440) && (b &= -513);
          if (b & 65536 && !P(d.mode)) throw new N(54);
          if (!g && (d ? 40960 === (d.mode & 61440) ? e = 32 : (e = ["r", "w", "rw"][b & 3], b & 512 && (e += "w"), e = P(d.mode) && ("r" !== e || b & 576) ? 31 : Ib(d, e)) : e = 44, e)) throw new N(e);
          b & 512 && !g && (e = d, e = "string" == typeof e ? S(e, { hb: true }).node : e, Wb(null, e, 0));
          b = Mb({ node: d, path: fa(d), flags: b & -131713, seekable: true, position: 0, Ma: d.Ma, uc: [], error: false });
          b.Ma.open && b.Ma.open(b);
          g && ka(d, c & 511);
          return b;
        }
        function na(a) {
          if (null === a.bb) throw new N(8);
          a.Eb && (a.Eb = null);
          try {
            a.Ma.close && a.Ma.close(a);
          } catch (b) {
            throw b;
          } finally {
            Bb[a.bb] = null;
          }
          a.bb = null;
        }
        function Xb(a, b, c) {
          if (null === a.bb) throw new N(8);
          if (!a.seekable || !a.Ma.Ya) throw new N(70);
          if (0 != c && 1 != c && 2 != c) throw new N(28);
          a.position = a.Ma.Ya(a, b, c);
          a.uc = [];
        }
        function Yb(a, b, c, d, e) {
          if (0 > d || 0 > e) throw new N(28);
          if (null === a.bb) throw new N(8);
          if (1 === (a.flags & 2097155)) throw new N(8);
          if (P(a.node.mode)) throw new N(31);
          if (!a.Ma.read) throw new N(28);
          var g = "undefined" != typeof e;
          if (!g) e = a.position;
          else if (!a.seekable) throw new N(70);
          b = a.Ma.read(a, b, c, d, e);
          g || (a.position += b);
          return b;
        }
        function ma(a, b, c, d, e) {
          if (0 > d || 0 > e) throw new N(28);
          if (null === a.bb) throw new N(8);
          if (0 === (a.flags & 2097155)) throw new N(8);
          if (P(a.node.mode)) throw new N(31);
          if (!a.Ma.write) throw new N(28);
          a.seekable && a.flags & 1024 && Xb(a, 0, 2);
          var g = "undefined" != typeof e;
          if (!g) e = a.position;
          else if (!a.seekable) throw new N(70);
          b = a.Ma.write(a, b, c, d, e, void 0);
          g || (a.position += b);
          return b;
        }
        function sa(a) {
          var b = b || 0;
          var c = "binary";
          "utf8" !== c && "binary" !== c && Ja(`Invalid encoding type "${c}"`);
          b = la(a, b);
          a = Ub(a).size;
          var d = new Uint8Array(a);
          Yb(b, d, 0, a, 0);
          "utf8" === c && (d = db(d));
          na(b);
          return d;
        }
        function W(a, b, c) {
          a = ha("/dev/" + a);
          var d = ia(!!b, !!c);
          W.Rb ?? (W.Rb = 64);
          var e = W.Rb++ << 8 | 0;
          rb(e, { open(g) {
            g.seekable = false;
          }, close() {
            c?.buffer?.length && c(10);
          }, read(g, h, q, w) {
            for (var t = 0, x = 0; x < w; x++) {
              try {
                var D = b();
              } catch (ib) {
                throw new N(29);
              }
              if (void 0 === D && 0 === t) throw new N(6);
              if (null === D || void 0 === D) break;
              t++;
              h[q + x] = D;
            }
            t && (g.node.$a = Date.now());
            return t;
          }, write(g, h, q, w) {
            for (var t = 0; t < w; t++) try {
              c(h[q + t]);
            } catch (x) {
              throw new N(29);
            }
            w && (g.node.Ua = g.node.Ta = Date.now());
            return t;
          } });
          Rb(a, d, e);
        }
        var X = {};
        function Y(a, b, c) {
          if ("/" === b.charAt(0)) return b;
          a = -100 === a ? "/" : T(a).path;
          if (0 == b.length) {
            if (!c) throw new N(44);
            return a;
          }
          return a + "/" + b;
        }
        function Zb(a, b) {
          F[a >> 2] = b.cc;
          F[a + 4 >> 2] = b.mode;
          F[a + 8 >> 2] = b.rc;
          F[a + 12 >> 2] = b.uid;
          F[a + 16 >> 2] = b.nc;
          F[a + 20 >> 2] = b.nb;
          G[a + 24 >> 3] = BigInt(b.size);
          E[a + 32 >> 2] = 4096;
          E[a + 36 >> 2] = b.$b;
          var c = b.$a.getTime(), d = b.Ua.getTime(), e = b.Ta.getTime();
          G[a + 40 >> 3] = BigInt(Math.floor(c / 1e3));
          F[a + 48 >> 2] = c % 1e3 * 1e6;
          G[a + 56 >> 3] = BigInt(Math.floor(d / 1e3));
          F[a + 64 >> 2] = d % 1e3 * 1e6;
          G[a + 72 >> 3] = BigInt(Math.floor(e / 1e3));
          F[a + 80 >> 2] = e % 1e3 * 1e6;
          G[a + 88 >> 3] = BigInt(b.oc);
          return 0;
        }
        var ic = void 0, Ac = () => {
          var a = E[+ic >> 2];
          ic += 4;
          return a;
        }, Cc = 0, Dc = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], Ec = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], Fc = {}, Gc = (a) => {
          if (!(a instanceof Pa || "unwind" == a)) throw a;
        }, Hc = (a) => {
          Da = a;
          Va || 0 < Cc || (k.onExit?.(a), Ca = true);
          throw new Pa(a);
        }, Ic = (a) => {
          if (!Ca) try {
            a();
          } catch (b) {
            Gc(b);
          } finally {
            if (!(Va || 0 < Cc)) try {
              Da = a = Da, Hc(a);
            } catch (b) {
              Gc(b);
            }
          }
        }, Jc = {}, Lc = () => {
          if (!Kc) {
            var a = { USER: "web_user", LOGNAME: "web_user", PATH: "/", PWD: "/", HOME: "/home/web_user", LANG: (globalThis.navigator?.language ?? "C").replace("-", "_") + ".UTF-8", _: va || "./this.program" }, b;
            for (b in Jc) void 0 === Jc[b] ? delete a[b] : a[b] = Jc[b];
            var c = [];
            for (b in a) c.push(`${b}=${a[b]}`);
            Kc = c;
          }
          return Kc;
        }, Kc, Mc = (a, b, c, d) => {
          var e = { string: (t) => {
            var x = 0;
            if (null !== t && void 0 !== t && 0 !== t) {
              x = gb(t) + 1;
              var D = y(x);
              M(t, C, D, x);
              x = D;
            }
            return x;
          }, array: (t) => {
            var x = y(t.length);
            m.set(t, x);
            return x;
          } };
          a = k["_" + a];
          var g = [], h = 0;
          if (d) for (var q = 0; q < d.length; q++) {
            var w = e[c[q]];
            w ? (0 === h && (h = oa()), g[q] = w(d[q])) : g[q] = d[q];
          }
          c = a(...g);
          return c = (function(t) {
            0 !== h && qa(h);
            return "string" === b ? z(t) : "boolean" === b ? !!t : t;
          })(c);
        }, ea = (a) => {
          var b = gb(a) + 1, c = ca(b);
          c && M(a, C, c, b);
          return c;
        }, Nc, Oc = [], A = (a) => {
          Nc.delete(Z.get(a));
          Z.set(a, null);
          Oc.push(a);
        }, Pc = (a) => {
          const b = a.length;
          return [b % 128 | 128, b >> 7, ...a];
        }, Qc = { i: 127, p: 127, j: 126, f: 125, d: 124, e: 111 }, Rc = (a) => Pc(Array.from(a, (b) => Qc[b])), ua = (a, b) => {
          if (!Nc) {
            Nc = /* @__PURE__ */ new WeakMap();
            var c = Z.length;
            if (Nc) for (var d = 0; d < 0 + c; d++) {
              var e = Z.get(d);
              e && Nc.set(e, d);
            }
          }
          if (c = Nc.get(a) || 0) return c;
          c = Oc.length ? Oc.pop() : Z.grow(1);
          try {
            Z.set(c, a);
          } catch (g) {
            if (!(g instanceof TypeError)) throw g;
            b = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, ...Pc([1, 96, ...Rc(b.slice(1)), ...Rc("v" === b[0] ? "" : b[0])]), 2, 7, 1, 1, 101, 1, 102, 0, 0, 7, 5, 1, 1, 102, 0, 0);
            b = new WebAssembly.Module(b);
            b = new WebAssembly.Instance(b, { e: { f: a } }).exports.f;
            Z.set(c, b);
          }
          Nc.set(a, c);
          return c;
        };
        R = Array(4096);
        Pb(O, "/");
        U("/tmp");
        U("/home");
        U("/home/web_user");
        (function() {
          U("/dev");
          rb(259, { read: () => 0, write: (d, e, g, h) => h, Ya: () => 0 });
          Rb("/dev/null", 259);
          qb(1280, tb);
          qb(1536, ub);
          Rb("/dev/tty", 1280);
          Rb("/dev/tty1", 1536);
          var a = new Uint8Array(1024), b = 0, c = () => {
            0 === b && (bb(a), b = a.byteLength);
            return a[--b];
          };
          W("random", c);
          W("urandom", c);
          U("/dev/shm");
          U("/dev/shm/tmp");
        })();
        (function() {
          U("/proc");
          var a = U("/proc/self");
          U("/proc/self/fd");
          Pb({ ab() {
            var b = wb(a, "fd", 16895, 73);
            b.Ma = { Ya: O.Ma.Ya };
            b.La = { mb(c, d) {
              c = +d;
              var e = T(c);
              c = { parent: null, ab: { Sb: "fake" }, La: { eb: () => e.path }, id: c + 1 };
              return c.parent = c;
            }, Ib() {
              return Array.from(Bb.entries()).filter(([, c]) => c).map(([c]) => c.toString());
            } };
            return b;
          } }, "/proc/self/fd");
        })();
        k.noExitRuntime && (Va = k.noExitRuntime);
        k.print && (Aa = k.print);
        k.printErr && (B = k.printErr);
        k.wasmBinary && (Ba = k.wasmBinary);
        k.thisProgram && (va = k.thisProgram);
        if (k.preInit) for ("function" == typeof k.preInit && (k.preInit = [k.preInit]); 0 < k.preInit.length; ) k.preInit.shift()();
        k.stackSave = () => oa();
        k.stackRestore = (a) => qa(a);
        k.stackAlloc = (a) => y(a);
        k.cwrap = (a, b, c, d) => {
          var e = !c || c.every((g) => "number" === g || "boolean" === g);
          return "string" !== b && e && !d ? k["_" + a] : (...g) => Mc(a, b, c, g);
        };
        k.addFunction = ua;
        k.removeFunction = A;
        k.UTF8ToString = z;
        k.stringToNewUTF8 = ea;
        k.writeArrayToMemory = (a, b) => {
          m.set(a, b);
        };
        var ca, da, yb, Sc, qa, y, oa, Ia, Z, Tc = {
          a: (a, b, c, d) => Ja(`Assertion failed: ${z(a)}, at: ` + [b ? z(b) : "unknown filename", c, d ? z(d) : "unknown function"]),
          i: function(a, b) {
            try {
              return a = z(a), ka(a, b), 0;
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return -c.Pa;
            }
          },
          L: function(a, b, c) {
            try {
              b = z(b);
              b = Y(a, b);
              if (c & -8) return -28;
              var d = S(b, { hb: true }).node;
              if (!d) return -44;
              a = "";
              c & 4 && (a += "r");
              c & 2 && (a += "w");
              c & 1 && (a += "x");
              return a && Ib(d, a) ? -2 : 0;
            } catch (e) {
              if ("undefined" == typeof X || "ErrnoError" !== e.name) throw e;
              return -e.Pa;
            }
          },
          j: function(a, b) {
            try {
              var c = T(a);
              Vb(c, c.node, b, false);
              return 0;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return -d.Pa;
            }
          },
          h: function(a) {
            try {
              var b = T(a);
              Ob(b, b.node, { timestamp: Date.now(), dc: false });
              return 0;
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return -c.Pa;
            }
          },
          b: function(a, b, c) {
            ic = c;
            try {
              var d = T(a);
              switch (b) {
                case 0:
                  var e = Ac();
                  if (0 > e) break;
                  for (; Bb[e]; ) e++;
                  return Nb(d, e).bb;
                case 1:
                case 2:
                  return 0;
                case 3:
                  return d.flags;
                case 4:
                  return e = Ac(), d.flags |= e, 0;
                case 12:
                  return e = Ac(), Ea[e + 0 >> 1] = 2, 0;
                case 13:
                case 14:
                  return 0;
              }
              return -28;
            } catch (g) {
              if ("undefined" == typeof X || "ErrnoError" !== g.name) throw g;
              return -g.Pa;
            }
          },
          g: function(a, b) {
            try {
              var c = T(a), d = c.node, e = c.Ma.Wa;
              a = e ? c : d;
              e ?? (e = d.La.Wa);
              Lb(e);
              var g = e(a);
              return Zb(b, g);
            } catch (h) {
              if ("undefined" == typeof X || "ErrnoError" !== h.name) throw h;
              return -h.Pa;
            }
          },
          H: function(a, b) {
            b = -9007199254740992 > b || 9007199254740992 < b ? NaN : Number(b);
            try {
              if (isNaN(b)) return -61;
              var c = T(a);
              if (0 > b || 0 === (c.flags & 2097155)) throw new N(28);
              Wb(c, c.node, b);
              return 0;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return -d.Pa;
            }
          },
          G: function(a, b) {
            try {
              if (0 === b) return -28;
              var c = gb("/") + 1;
              if (b < c) return -68;
              M("/", C, a, b);
              return c;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return -d.Pa;
            }
          },
          K: function(a, b) {
            try {
              return a = z(a), Zb(b, Ub(a, true));
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return -c.Pa;
            }
          },
          C: function(a, b, c) {
            try {
              return b = z(b), b = Y(a, b), U(b, c), 0;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return -d.Pa;
            }
          },
          J: function(a, b, c, d) {
            try {
              b = z(b);
              var e = d & 256;
              b = Y(a, b, d & 4096);
              return Zb(c, e ? Ub(b, true) : Ub(b));
            } catch (g) {
              if ("undefined" == typeof X || "ErrnoError" !== g.name) throw g;
              return -g.Pa;
            }
          },
          x: function(a, b, c, d) {
            ic = d;
            try {
              b = z(b);
              b = Y(a, b);
              var e = d ? Ac() : 0;
              return la(b, c, e).bb;
            } catch (g) {
              if ("undefined" == typeof X || "ErrnoError" !== g.name) throw g;
              return -g.Pa;
            }
          },
          v: function(a, b, c, d) {
            try {
              b = z(b);
              b = Y(a, b);
              if (0 >= d) return -28;
              var e = S(b).node;
              if (!e) throw new N(44);
              if (!e.La.eb) throw new N(28);
              var g = e.La.eb(e);
              var h = Math.min(d, gb(g)), q = m[c + h];
              M(g, C, c, d + 1);
              m[c + h] = q;
              return h;
            } catch (w) {
              if ("undefined" == typeof X || "ErrnoError" !== w.name) throw w;
              return -w.Pa;
            }
          },
          u: function(a) {
            try {
              return a = z(a), Tb(a), 0;
            } catch (b) {
              if ("undefined" == typeof X || "ErrnoError" !== b.name) throw b;
              return -b.Pa;
            }
          },
          f: function(a, b) {
            try {
              return a = z(a), Zb(b, Ub(a));
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return -c.Pa;
            }
          },
          r: function(a, b, c) {
            try {
              b = z(b);
              b = Y(a, b);
              if (c) if (512 === c) Tb(b);
              else return -28;
              else ta(b);
              return 0;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return -d.Pa;
            }
          },
          q: function(a, b, c) {
            try {
              b = z(b);
              b = Y(a, b, true);
              var d = Date.now(), e, g;
              if (c) {
                var h = F[c >> 2] + 4294967296 * E[c + 4 >> 2], q = E[c + 8 >> 2];
                1073741823 == q ? e = d : 1073741822 == q ? e = null : e = 1e3 * h + q / 1e6;
                c += 16;
                h = F[c >> 2] + 4294967296 * E[c + 4 >> 2];
                q = E[c + 8 >> 2];
                1073741823 == q ? g = d : 1073741822 == q ? g = null : g = 1e3 * h + q / 1e6;
              } else g = e = d;
              if (null !== (g ?? e)) {
                a = e;
                var w = S(b, { hb: true }).node;
                Lb(w.La.Xa)(w, { $a: a, Ua: g });
              }
              return 0;
            } catch (t) {
              if ("undefined" == typeof X || "ErrnoError" !== t.name) throw t;
              return -t.Pa;
            }
          },
          m: () => Ja(""),
          l: () => {
            Va = false;
            Cc = 0;
          },
          A: function(a, b) {
            a = -9007199254740992 > a || 9007199254740992 < a ? NaN : Number(a);
            a = new Date(1e3 * a);
            E[b >> 2] = a.getSeconds();
            E[b + 4 >> 2] = a.getMinutes();
            E[b + 8 >> 2] = a.getHours();
            E[b + 12 >> 2] = a.getDate();
            E[b + 16 >> 2] = a.getMonth();
            E[b + 20 >> 2] = a.getFullYear() - 1900;
            E[b + 24 >> 2] = a.getDay();
            var c = a.getFullYear();
            E[b + 28 >> 2] = (0 !== c % 4 || 0 === c % 100 && 0 !== c % 400 ? Ec : Dc)[a.getMonth()] + a.getDate() - 1 | 0;
            E[b + 36 >> 2] = -(60 * a.getTimezoneOffset());
            c = new Date(a.getFullYear(), 6, 1).getTimezoneOffset();
            var d = new Date(a.getFullYear(), 0, 1).getTimezoneOffset();
            E[b + 32 >> 2] = (c != d && a.getTimezoneOffset() == Math.min(d, c)) | 0;
          },
          y: function(a, b, c, d, e, g, h) {
            e = -9007199254740992 > e || 9007199254740992 < e ? NaN : Number(e);
            try {
              var q = T(d);
              if (0 !== (b & 2) && 0 === (c & 2) && 2 !== (q.flags & 2097155)) throw new N(2);
              if (1 === (q.flags & 2097155)) throw new N(2);
              if (!q.Ma.sb) throw new N(43);
              if (!a) throw new N(28);
              var w = q.Ma.sb(q, a, e, b, c);
              var t = w.tc;
              E[g >> 2] = w.Ub;
              F[h >> 2] = t;
              return 0;
            } catch (x) {
              if ("undefined" == typeof X || "ErrnoError" !== x.name) throw x;
              return -x.Pa;
            }
          },
          z: function(a, b, c, d, e, g) {
            g = -9007199254740992 > g || 9007199254740992 < g ? NaN : Number(g);
            try {
              var h = T(e);
              if (c & 2) {
                if (32768 !== (h.node.mode & 61440)) throw new N(43);
                d & 2 || h.Ma.tb && h.Ma.tb(h, C.slice(a, a + b), g, b, d);
              }
            } catch (q) {
              if ("undefined" == typeof X || "ErrnoError" !== q.name) throw q;
              return -q.Pa;
            }
          },
          n: (a, b) => {
            Fc[a] && (clearTimeout(Fc[a].id), delete Fc[a]);
            if (!b) return 0;
            var c = setTimeout(() => {
              delete Fc[a];
              Ic(() => Sc(a, performance.now()));
            }, b);
            Fc[a] = { id: c, Hc: b };
            return 0;
          },
          B: (a, b, c, d) => {
            var e = (/* @__PURE__ */ new Date()).getFullYear(), g = new Date(e, 0, 1).getTimezoneOffset();
            e = new Date(e, 6, 1).getTimezoneOffset();
            F[a >> 2] = 60 * Math.max(g, e);
            E[b >> 2] = Number(g != e);
            b = (h) => {
              var q = Math.abs(h);
              return `UTC${0 <= h ? "-" : "+"}${String(Math.floor(q / 60)).padStart(2, "0")}${String(q % 60).padStart(2, "0")}`;
            };
            a = b(g);
            b = b(e);
            e < g ? (M(a, C, c, 17), M(b, C, d, 17)) : (M(a, C, d, 17), M(b, C, c, 17));
          },
          d: () => Date.now(),
          s: () => 2147483648,
          c: () => performance.now(),
          o: (a) => {
            var b = C.length;
            a >>>= 0;
            if (2147483648 < a) return false;
            for (var c = 1; 4 >= c; c *= 2) {
              var d = b * (1 + 0.2 / c);
              d = Math.min(d, a + 100663296);
              a: {
                d = (Math.min(2147483648, 65536 * Math.ceil(Math.max(a, d) / 65536)) - Ia.buffer.byteLength + 65535) / 65536 | 0;
                try {
                  Ia.grow(d);
                  Ha();
                  var e = 1;
                  break a;
                } catch (g) {
                }
                e = void 0;
              }
              if (e) return true;
            }
            return false;
          },
          E: (a, b) => {
            var c = 0, d = 0, e;
            for (e of Lc()) {
              var g = b + c;
              F[a + d >> 2] = g;
              c += M(e, C, g, Infinity) + 1;
              d += 4;
            }
            return 0;
          },
          F: (a, b) => {
            var c = Lc();
            F[a >> 2] = c.length;
            a = 0;
            for (var d of c) a += gb(d) + 1;
            F[b >> 2] = a;
            return 0;
          },
          e: function(a) {
            try {
              var b = T(a);
              na(b);
              return 0;
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return c.Pa;
            }
          },
          p: function(a, b) {
            try {
              var c = T(a);
              m[b] = c.Va ? 2 : P(c.mode) ? 3 : 40960 === (c.mode & 61440) ? 7 : 4;
              Ea[b + 2 >> 1] = 0;
              G[b + 8 >> 3] = BigInt(0);
              G[b + 16 >> 3] = BigInt(0);
              return 0;
            } catch (d) {
              if ("undefined" == typeof X || "ErrnoError" !== d.name) throw d;
              return d.Pa;
            }
          },
          w: function(a, b, c, d) {
            try {
              a: {
                var e = T(a);
                a = b;
                for (var g, h = b = 0; h < c; h++) {
                  var q = F[a >> 2], w = F[a + 4 >> 2];
                  a += 8;
                  var t = Yb(e, m, q, w, g);
                  if (0 > t) {
                    var x = -1;
                    break a;
                  }
                  b += t;
                  if (t < w) break;
                  "undefined" != typeof g && (g += t);
                }
                x = b;
              }
              F[d >> 2] = x;
              return 0;
            } catch (D) {
              if ("undefined" == typeof X || "ErrnoError" !== D.name) throw D;
              return D.Pa;
            }
          },
          D: function(a, b, c, d) {
            b = -9007199254740992 > b || 9007199254740992 < b ? NaN : Number(b);
            try {
              if (isNaN(b)) return 61;
              var e = T(a);
              Xb(e, b, c);
              G[d >> 3] = BigInt(e.position);
              e.Eb && 0 === b && 0 === c && (e.Eb = null);
              return 0;
            } catch (g) {
              if ("undefined" == typeof X || "ErrnoError" !== g.name) throw g;
              return g.Pa;
            }
          },
          I: function(a) {
            try {
              var b = T(a);
              return b.Ma?.lb?.(b);
            } catch (c) {
              if ("undefined" == typeof X || "ErrnoError" !== c.name) throw c;
              return c.Pa;
            }
          },
          t: function(a, b, c, d) {
            try {
              a: {
                var e = T(a);
                a = b;
                for (var g, h = b = 0; h < c; h++) {
                  var q = F[a >> 2], w = F[a + 4 >> 2];
                  a += 8;
                  var t = ma(e, m, q, w, g);
                  if (0 > t) {
                    var x = -1;
                    break a;
                  }
                  b += t;
                  if (t < w) break;
                  "undefined" != typeof g && (g += t);
                }
                x = b;
              }
              F[d >> 2] = x;
              return 0;
            } catch (D) {
              if ("undefined" == typeof X || "ErrnoError" !== D.name) throw D;
              return D.Pa;
            }
          },
          k: Hc
        };
        function Uc() {
          function a() {
            k.calledRun = true;
            if (!Ca) {
              if (!k.noFSInit && !Db) {
                var b, c;
                Db = true;
                b ?? (b = k.stdin);
                c ?? (c = k.stdout);
                d ?? (d = k.stderr);
                b ? W("stdin", b) : Sb("/dev/tty", "/dev/stdin");
                c ? W("stdout", null, c) : Sb("/dev/tty", "/dev/stdout");
                d ? W("stderr", null, d) : Sb("/dev/tty1", "/dev/stderr");
                la("/dev/stdin", 0);
                la("/dev/stdout", 1);
                la("/dev/stderr", 1);
              }
              Vc.N();
              Eb = false;
              k.onRuntimeInitialized?.();
              if (k.postRun) for ("function" == typeof k.postRun && (k.postRun = [k.postRun]); k.postRun.length; ) {
                var d = k.postRun.shift();
                Ra.push(d);
              }
              Qa(Ra);
            }
          }
          if (0 < J) Ua = Uc;
          else {
            if (k.preRun) for ("function" == typeof k.preRun && (k.preRun = [k.preRun]); k.preRun.length; ) Ta();
            Qa(Sa);
            0 < J ? Ua = Uc : k.setStatus ? (k.setStatus("Running..."), setTimeout(() => {
              setTimeout(() => k.setStatus(""), 1);
              a();
            }, 1)) : a();
          }
        }
        var Vc;
        (async function() {
          function a(c) {
            c = Vc = c.exports;
            k._sqlite3_free = c.P;
            k._sqlite3_value_text = c.Q;
            k._sqlite3_prepare_v2 = c.R;
            k._sqlite3_step = c.S;
            k._sqlite3_reset = c.T;
            k._sqlite3_exec = c.U;
            k._sqlite3_finalize = c.V;
            k._sqlite3_column_name = c.W;
            k._sqlite3_column_text = c.X;
            k._sqlite3_column_type = c.Y;
            k._sqlite3_errmsg = c.Z;
            k._sqlite3_clear_bindings = c._;
            k._sqlite3_value_blob = c.$;
            k._sqlite3_value_bytes = c.aa;
            k._sqlite3_value_double = c.ba;
            k._sqlite3_value_int = c.ca;
            k._sqlite3_value_type = c.da;
            k._sqlite3_result_blob = c.ea;
            k._sqlite3_result_double = c.fa;
            k._sqlite3_result_error = c.ga;
            k._sqlite3_result_int = c.ha;
            k._sqlite3_result_int64 = c.ia;
            k._sqlite3_result_null = c.ja;
            k._sqlite3_result_text = c.ka;
            k._sqlite3_aggregate_context = c.la;
            k._sqlite3_column_count = c.ma;
            k._sqlite3_data_count = c.na;
            k._sqlite3_column_blob = c.oa;
            k._sqlite3_column_bytes = c.pa;
            k._sqlite3_column_double = c.qa;
            k._sqlite3_bind_blob = c.ra;
            k._sqlite3_bind_double = c.sa;
            k._sqlite3_bind_int = c.ta;
            k._sqlite3_bind_text = c.ua;
            k._sqlite3_bind_parameter_index = c.va;
            k._sqlite3_sql = c.wa;
            k._sqlite3_normalized_sql = c.xa;
            k._sqlite3_changes = c.ya;
            k._sqlite3_close_v2 = c.za;
            k._sqlite3_create_function_v2 = c.Aa;
            k._sqlite3_update_hook = c.Ba;
            k._sqlite3_open = c.Ca;
            ca = k._malloc = c.Da;
            da = k._free = c.Ea;
            k._RegisterExtensionFunctions = c.Fa;
            yb = c.Ga;
            Sc = c.Ha;
            qa = c.Ia;
            y = c.Ja;
            oa = c.Ka;
            Ia = c.M;
            Z = c.O;
            Ha();
            J--;
            k.monitorRunDependencies?.(J);
            0 == J && Ua && (c = Ua, Ua = null, c());
            return Vc;
          }
          J++;
          k.monitorRunDependencies?.(J);
          var b = { a: Tc };
          if (k.instantiateWasm) return new Promise((c) => {
            k.instantiateWasm(b, (d, e) => {
              c(a(d, e));
            });
          });
          La ?? (La = k.locateFile ? k.locateFile("sql-wasm-browser.wasm", xa) : xa + "sql-wasm-browser.wasm");
          return a((await Oa(b)).instance);
        })();
        Uc();
        return Module;
      });
      return initSqlJsPromise;
    };
    if (typeof exports === "object" && typeof module === "object") {
      module.exports = initSqlJs2;
      module.exports.default = initSqlJs2;
    } else if (typeof define === "function" && define["amd"]) {
      define([], function() {
        return initSqlJs2;
      });
    } else if (typeof exports === "object") {
      exports["Module"] = initSqlJs2;
    }
  }
});

// src/types.ts
function isConstrainedCondition(c) {
  return "type" in c && "key" in c && "value" in c;
}
function isMultiKeyCondition(c) {
  return "type" in c && "keys" in c && Array.isArray(c.keys);
}
function isMultiTypeCondition(c) {
  return "types" in c && !("keys" in c);
}
function isMultiTypeConstrainedCondition(c) {
  return "types" in c && "keys" in c;
}
function isKeyOnlyCondition(c) {
  return !("type" in c) && !("types" in c) && "keys" in c && Array.isArray(c.keys);
}
function normalizeCondition(c) {
  if (isConstrainedCondition(c)) {
    return { type: c.type, keys: [{ name: c.key, value: c.value }] };
  }
  return c;
}
function hasKeys(c) {
  return "keys" in c && Array.isArray(c.keys) && c.keys.length > 0;
}
var QueryResult = class {
  constructor(events, position2, conditions) {
    __publicField(this, "events");
    __publicField(this, "position");
    __publicField(this, "conditions");
    this.events = events;
    this.position = position2;
    this.conditions = conditions;
  }
  /** Number of events in the result */
  get count() {
    return this.events.length;
  }
  /** Get the append condition for use with store.append() */
  get appendCondition() {
    return createAppendCondition(this.conditions, this.position);
  }
  /** Whether the result contains no events */
  isEmpty() {
    return this.events.length === 0;
  }
  /** Get the first event, or undefined if empty */
  first() {
    return this.events[0];
  }
  /** Get the last event, or undefined if empty */
  last() {
    return this.events[this.events.length - 1];
  }
};
function isConflict(result) {
  return result.conflict;
}
function createAppendCondition(failIfEventsMatch, after) {
  return {
    failIfEventsMatch,
    after,
    mergeWith(...others) {
      return mergeConditions(this, ...others);
    }
  };
}
function mergeConditions(...conditions) {
  const parts = conditions.flatMap(
    (c) => c.parts ?? [{ failIfEventsMatch: c.failIfEventsMatch, after: c.after }]
  );
  const after = parts.some((p) => p.after === void 0) ? void 0 : parts.map((p) => p.after).reduce((a, b) => a < b ? a : b, parts[0]?.after ?? 0n);
  const merged = createAppendCondition(
    // An empty list means "all events", adding to it must not narrow it down
    parts.some((p) => p.failIfEventsMatch.length === 0) ? [] : parts.flatMap((p) => p.failIfEventsMatch),
    conditions.length === 0 ? void 0 : after
  );
  return parts.length > 1 ? { ...merged, parts } : merged;
}

// src/config/extractor.ts
function resolvePath(obj, path, from = 0) {
  let value = obj;
  for (let i = from; i < path.length; i++) {
    if (value === null || typeof value !== "object") return [void 0];
    value = value[path[i]];
    if (Array.isArray(value)) {
      return value.flat(Infinity).flatMap((entry) => resolvePath(entry, path, i + 1));
    }
  }
  return [value];
}
function firstWithValue(event, paths) {
  let values = [void 0];
  for (const path of paths) {
    values = resolvePath(event, path);
    if (values.length === 0 || values.some((v) => v !== null && v !== void 0)) break;
  }
  return values;
}
function applyTransform(value, transform) {
  if (!transform) {
    return value;
  }
  switch (transform) {
    case "LOWER":
      return value.toLowerCase();
    case "UPPER":
      return value.toUpperCase();
    case "MONTH": {
      const match = value.match(/^(\d{4}-\d{2})/);
      if (!match) {
        throw new Error(`Cannot extract MONTH from value: ${value}`);
      }
      return match[1];
    }
    case "YEAR": {
      const match = value.match(/^(\d{4})/);
      if (!match) {
        throw new Error(`Cannot extract YEAR from value: ${value}`);
      }
      return match[1];
    }
    case "DATE": {
      const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
      if (!match) {
        throw new Error(`Cannot extract DATE from value: ${value}`);
      }
      return match[1];
    }
    default:
      throw new Error(`Unknown transform: ${transform}`);
  }
}
var KeyExtractionError = class extends Error {
  constructor(eventType, keyName, path, message) {
    super(`Key extraction failed for ${eventType}.${keyName} (path: ${path}): ${message}`);
    __publicField(this, "eventType", eventType);
    __publicField(this, "keyName", keyName);
    __publicField(this, "path", path);
    this.name = "KeyExtractionError";
  }
};
var KeyExtractor = class {
  constructor(config) {
    /** Prepared once, because this runs for every event that is written or read */
    __publicField(this, "definitions");
    this.definitions = new Map(
      Object.entries(config.eventTypes).map(([type, entry]) => [
        type,
        entry.keys.map((def) => ({
          ...def,
          parts: [def.path].flat().map((p) => p.split("."))
        }))
      ])
    );
  }
  /**
   * Extract all consistency keys from an event
   */
  extract(event) {
    const keys = [];
    const add = (name, value) => {
      if (!keys.some((k) => k.name === name && k.value === value)) keys.push({ name, value });
    };
    for (const keyDef of this.definitions.get(event.type) ?? []) {
      for (const rawValue of firstWithValue(event, keyDef.parts)) {
        if (rawValue === null || rawValue === void 0) {
          const handling = keyDef.nullHandling ?? "error";
          switch (handling) {
            case "skip":
              continue;
            case "default":
              if (keyDef.defaultValue === void 0) {
                throw new KeyExtractionError(
                  event.type,
                  keyDef.name,
                  String(keyDef.path),
                  'nullHandling is "default" but no defaultValue provided'
                );
              }
              add(keyDef.name, keyDef.defaultValue);
              continue;
            case "error":
            default:
              throw new KeyExtractionError(
                event.type,
                keyDef.name,
                String(keyDef.path),
                "Path resolved to null/undefined"
              );
          }
        }
        let stringValue;
        if (typeof rawValue === "string") {
          stringValue = rawValue;
        } else if (typeof rawValue === "number" || typeof rawValue === "bigint") {
          stringValue = String(rawValue);
        } else if (typeof rawValue === "boolean") {
          stringValue = rawValue ? "true" : "false";
        } else {
          throw new KeyExtractionError(
            event.type,
            keyDef.name,
            String(keyDef.path),
            `Cannot convert value of type ${typeof rawValue} to string`
          );
        }
        const finalValue = applyTransform(stringValue, keyDef.transform);
        add(keyDef.name, finalValue);
      }
    }
    return keys;
  }
};

// src/errors.ts
var ConfigMismatchError = class extends Error {
  constructor(storedHash, currentHash) {
    super(
      `Config hash mismatch (stored: ${storedHash}, current: ${currentHash}). Keys of event types that are already stored have changed. Run "npx boundlessdb reindex" first.`
    );
    __publicField(this, "storedHash", storedHash);
    __publicField(this, "currentHash", currentHash);
    this.name = "ConfigMismatchError";
  }
};
var UnknownKeyError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "UnknownKeyError";
  }
};
var DuplicateEventError = class extends Error {
  constructor(options) {
    super("An event with the same id is already stored, nothing was appended", options);
    this.name = "DuplicateEventError";
  }
};
var TooManyConflictsError = class extends Error {
  constructor(attempts) {
    super(`The command was tried ${attempts} times, and there was a conflict each time`);
    __publicField(this, "attempts", attempts);
    this.name = "TooManyConflictsError";
  }
};
function asDuplicate(error) {
  const text = `${error?.message} ${error?.constraint}`;
  const unique = error?.code === "23505" || text.includes("UNIQUE constraint failed");
  return unique && text.includes("event_id") ? new DuplicateEventError({ cause: error }) : error;
}

// src/config/hash.ts
function sortObjectKeys(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  const sorted = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = sortObjectKeys(obj[key]);
  }
  return sorted;
}
function hashConfig(config) {
  return hashOf(config);
}
function hashOf(value) {
  const normalized = JSON.stringify(sortObjectKeys(value));
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// src/config/fit.ts
var CONFIG_ROWS = "SELECT key, value FROM metadata WHERE key IN ('config_hash', 'config_types')";
function toStoredMark(rows) {
  const value = (key) => rows.find((r) => r.key === key)?.value;
  return { hash: value("config_hash"), types: value("config_types") };
}
function markOf(config) {
  const types = {};
  for (const [type, definition] of Object.entries(config.eventTypes)) {
    if (definition?.keys.length) types[type] = hashOf(definition.keys);
  }
  return { hash: hashConfig(config), types };
}
function typesOf(stored) {
  if (!stored.types) return void 0;
  const mark = JSON.parse(stored.types);
  return mark.hash === stored.hash ? new Map(Object.entries(mark.types)) : void 0;
}
function checkFit(stored, own, appended = []) {
  if (!stored.hash || stored.hash === own.hash) return;
  const types = typesOf(stored);
  const known = types && Object.entries(own.types).every(([type, hash]) => types.get(type) === hash);
  if (!known || appended.some((type) => types.has(type) && !Object.hasOwn(own.types, type)))
    throw new ConfigMismatchError(stored.hash, own.hash);
}
function checkAppend(stored, { config, configHash }, events) {
  if (config) checkFit(stored, config, [...new Set(events.map((e) => e.type))]);
  else if (stored.hash && configHash && stored.hash !== configHash)
    throw new ConfigMismatchError(stored.hash, configHash);
}
function planFit(stored, own) {
  if (!stored.hash) return { store: true, without: [] };
  const types = typesOf(stored);
  if (stored.hash === own.hash) return { store: !types, without: [] };
  if (!types) throw new ConfigMismatchError(stored.hash, own.hash);
  const without = Object.keys(own.types).filter((type) => types.get(type) !== own.types[type]);
  if (without.length === 0) return { store: false, without };
  if ([...types.keys()].some((type) => !Object.hasOwn(own.types, type)))
    throw new ConfigMismatchError(stored.hash, own.hash);
  return { store: true, without };
}

// src/config/known-keys.ts
var KnownKeys = class {
  constructor(config) {
    __publicField(this, "byType");
    __publicField(this, "warned", /* @__PURE__ */ new Set());
    this.byType = new Map(
      Object.entries(config.eventTypes).map(([type, definition]) => [
        type,
        new Set(definition?.keys.map((k) => k.name))
      ])
    );
  }
  check(conditions) {
    for (const condition of conditions.map(normalizeCondition)) {
      const keys = "keys" in condition ? condition.keys : [];
      if (keys.length === 0) continue;
      for (const { name, value } of keys) {
        if (typeof value !== "string")
          throw new TypeError(`The value of the key "${name}" has to be a text, not ${value}`);
      }
      const names = [...new Set(keys.map((k) => k.name))];
      if ("type" in condition) this.checkTypes([condition.type], names);
      else if ("types" in condition) this.checkTypes(condition.types, names);
      else this.checkAnyType(names);
    }
  }
  checkTypes(types, names) {
    const problems = types.flatMap((type) => {
      const known = this.byType.get(type);
      const missing = names.find((name) => !known?.has(name));
      if (missing === void 0) return [];
      return known ? `"${type}" has no key "${missing}" in the consistency config. ${list(known, "It has")}` : `"${type}" is not in the consistency config, so it has no key "${missing}"`;
    });
    if (problems.length === types.length) throw new UnknownKeyError(problems.join(". "));
    for (const problem of problems) {
      if (this.warned.has(problem)) continue;
      this.warned.add(problem);
      console.warn(`[BoundlessDB] A query never finds events of one of its types: ${problem}`);
    }
  }
  checkAnyType(names) {
    const all = new Set([...this.byType.values()].flatMap((known) => [...known]));
    const missing = names.find((name) => !all.has(name));
    if (missing !== void 0)
      throw new UnknownKeyError(
        `No event type has the key "${missing}" in the consistency config. ${list(all, "There are")}`
      );
    if (![...this.byType.values()].some((known) => names.every((name) => known.has(name))))
      throw new UnknownKeyError(
        `No event type has all of these keys in the consistency config: ${names.join(", ")}. For events with one or the other, call matchKeys() once for each`
      );
  }
};
var list = (known, start) => known.size > 0 ? `${start}: ${[...known].join(", ")}` : `${start} none`;

// src/turns.ts
var MAX_WAIT_MS = 1e3;
var CROWDED_MS = 1e3;
var Turns = class {
  constructor() {
    /** Who is waiting, by what they are about. An entry without anybody waiting means that somebody has the turn */
    __publicField(this, "lines", /* @__PURE__ */ new Map());
    /** What other processes are after too, and until when we assume that */
    __publicField(this, "crowded", /* @__PURE__ */ new Map());
  }
  /** Others who come later must not get in ahead, only because they do not know yet that there is a line */
  markCrowded(topics) {
    const now = Date.now();
    for (const [topic, until] of this.crowded) if (until < now) this.crowded.delete(topic);
    for (const topic of topics) this.crowded.set(topic, now + CROWDED_MS);
  }
  whatIsCrowded(topics) {
    if (this.crowded.size === 0) return [];
    const now = Date.now();
    return topics.filter((topic) => (this.crowded.get(topic) ?? 0) > now);
  }
  isBusy(topics) {
    return topics.some((topic) => this.lines.has(topic));
  }
  async take(topics) {
    const until = Date.now() + MAX_WAIT_MS;
    const mine = [];
    let waited = false;
    for (const topic of [...new Set(topics)].sort()) {
      const line = this.lines.get(topic);
      if (!line) this.lines.set(topic, []);
      else {
        waited = true;
        if (!await this.wait(line, until - Date.now())) continue;
      }
      mine.push(topic);
    }
    return { waited, end: () => mine.splice(0).forEach((topic) => this.next(topic)) };
  }
  wait(line, ms) {
    return new Promise((resolve) => {
      const called = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(
        () => {
          line.splice(line.indexOf(called), 1);
          resolve(false);
        },
        Math.max(0, ms)
      );
      line.push(called);
    });
  }
  next(topic) {
    const called = this.lines.get(topic)?.shift();
    if (called) called();
    else this.lines.delete(topic);
  }
};

// src/command.ts
async function executeCommand(context, command, options) {
  const { evolve, decide, id: id2, maxAttempts = 10 } = command;
  const duplicate = (position2, attempts) => ({
    events: [],
    position: position2,
    attempts,
    duplicate: true
  });
  const executed = async () => id2 !== void 0 && await context.hasEvent(eventId(id2, 0));
  if (await executed()) return duplicate(0n, 0);
  const query = context.toQuery(command.query);
  if (query.limit !== void 0 || query.backwards || query.fromPosition !== void 0) {
    throw new Error("The query of a command cannot use .limit(), .backwards() or .fromPosition()");
  }
  const topics = query.conditions.map((c) => JSON.stringify(c));
  const takesTurns = options?.tx === void 0;
  let turn;
  let shared;
  const { turns, takeSharedTurn } = context;
  try {
    if (takesTurns) {
      const crowded = takeSharedTurn ? turns.whatIsCrowded(topics) : [];
      if (crowded.length > 0 || turns.isBusy(topics)) turn = await turns.take(topics);
      if (crowded.length > 0) await shareTurn(crowded);
    }
    return await run();
  } finally {
    shared?.end();
    turn?.end();
  }
  async function shareTurn(about) {
    shared = await takeSharedTurn(about, MAX_WAIT_MS);
    if (shared.waited) turns.markCrowded(about);
    return shared.waited;
  }
  async function run() {
    const snapshot = command.snapshot && new Snapshot(context, command.snapshot);
    const remembered = await snapshot?.load();
    const read = await context.read({ ...query, fromPosition: remembered?.position });
    let state = read.events.reduce(evolve, remembered ? remembered.state : command.init());
    let condition = read.appendCondition;
    let position2 = read.position;
    if (snapshot && read.count >= snapshot.every) await snapshot.save(state, position2);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let events;
      try {
        events = await decide(state);
      } catch (error) {
        if (await executed()) return duplicate(position2, attempt);
        throw error;
      }
      if (events.length === 0) return { events, position: position2, attempts: attempt, duplicate: false };
      const own = id2 === void 0 ? events : events.map((e, i) => ({ ...e, id: eventId(id2, i) }));
      let result;
      try {
        result = await context.append(own, condition, options);
      } catch (error) {
        if (id2 !== void 0 && error instanceof DuplicateEventError)
          return duplicate(position2, attempt);
        throw error;
      }
      if (!result.conflict) {
        return { events: own, position: result.position, attempts: attempt, duplicate: false };
      }
      if (await executed()) return duplicate(position2, attempt);
      state = result.conflictingEvents.reduce(evolve, state);
      condition = result.appendCondition;
      position2 = result.conflictingEvents[result.conflictingEvents.length - 1].position;
      if (!takesTurns || shared || turn && !takeSharedTurn) continue;
      const { conflictingEvents } = result;
      const contested = topics.filter(
        (_, i) => conflictingEvents.some((event) => context.matches(query.conditions[i], event))
      );
      const about = contested.length > 0 ? contested : topics;
      let waited;
      if (turn) {
        turns.markCrowded(about);
        waited = await shareTurn(about);
      } else ({ waited } = turn = await turns.take(about));
      if (!waited) continue;
      const news = await context.read({ ...query, fromPosition: condition.after });
      if (news.count === 0) continue;
      state = news.events.reduce(evolve, state);
      condition = news.appendCondition;
      position2 = news.position;
    }
    throw new TooManyConflictsError(maxAttempts);
  }
}
var eventId = (command, index) => `${command}:${index}`;
var SNAPSHOT_PREFIX = "snapshot:";
var Snapshot = class {
  constructor(context, options) {
    __publicField(this, "context", context);
    __publicField(this, "options", options);
    __publicField(this, "every");
    __publicField(this, "name");
    __publicField(this, "version");
    if (!context.snapshots) throw new Error("This storage does not support snapshots");
    this.every = options.every ?? 100;
    this.name = SNAPSHOT_PREFIX + options.name;
    this.version = options.version ?? 1;
  }
  async load() {
    const { key } = this.options;
    const states = await this.context.snapshots.loadStates(this.name, this.version, [key]);
    const found = states.get(key);
    if (!found || found.config !== this.context.configHash) return void 0;
    return { state: found.state, position: BigInt(found.position) };
  }
  async save(state, position2) {
    const value = { state, position: position2.toString(), config: this.context.configHash };
    try {
      await this.context.snapshots.save({
        name: this.name,
        version: this.version,
        from: 0n,
        to: 0n,
        states: /* @__PURE__ */ new Map([[this.options.key, value]])
      });
    } catch (error) {
      console.warn("[BoundlessDB] Snapshot not saved:", error);
    }
  }
};

// src/config/validator.ts
var ConfigValidationError = class extends Error {
  constructor(errors) {
    super(`Configuration validation failed:
${errors.map((e) => `  - ${e}`).join("\n")}`);
    __publicField(this, "errors", errors);
    this.name = "ConfigValidationError";
  }
};
var VALID_TRANSFORMS = ["LOWER", "UPPER", "MONTH", "YEAR", "DATE"];
var VALID_NULL_HANDLING = ["error", "skip", "default"];
var KEY_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;
var PATH_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;
function validatePath(path) {
  return typeof path === "string" && PATH_PATTERN.test(path) ? void 0 : `"${path}" must be a valid dot-notation path`;
}
function validateKeyDef(eventType, keyDef, index) {
  const errors = [];
  const prefix = `eventTypes.${eventType}.keys[${index}]`;
  const name = keyDef.name;
  if (!name) {
    errors.push(`${prefix}.name is required`);
  } else if (!KEY_NAME_PATTERN.test(name)) {
    errors.push(`${prefix}.name "${name}" must match pattern ${KEY_NAME_PATTERN}`);
  }
  const paths = Array.isArray(keyDef.path) ? keyDef.path : [keyDef.path];
  if (!keyDef.path || paths.length === 0) {
    errors.push(`${prefix}.path is required`);
  }
  for (const path of keyDef.path ? paths : []) {
    const problem = validatePath(path);
    if (problem) errors.push(`${prefix}.path ${problem}`);
  }
  if (keyDef.transform !== void 0) {
    if (!VALID_TRANSFORMS.includes(keyDef.transform)) {
      errors.push(
        `${prefix}.transform "${keyDef.transform}" must be one of: ${VALID_TRANSFORMS.join(", ")}`
      );
    }
  }
  if (keyDef.nullHandling !== void 0) {
    if (!VALID_NULL_HANDLING.includes(keyDef.nullHandling)) {
      errors.push(
        `${prefix}.nullHandling "${keyDef.nullHandling}" must be one of: ${VALID_NULL_HANDLING.join(", ")}`
      );
    }
    if (keyDef.nullHandling === "default" && keyDef.defaultValue === void 0) {
      errors.push(`${prefix}.defaultValue is required when nullHandling is "default"`);
    }
  }
  return errors;
}
function validateConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object") {
    throw new ConfigValidationError(["Configuration must be an object"]);
  }
  if (!config.eventTypes || typeof config.eventTypes !== "object") {
    throw new ConfigValidationError(["eventTypes must be an object"]);
  }
  for (const [eventType, eventConfig] of Object.entries(config.eventTypes)) {
    if (!eventConfig || typeof eventConfig !== "object") {
      errors.push(`eventTypes.${eventType} must be an object`);
      continue;
    }
    if (!Array.isArray(eventConfig.keys)) {
      errors.push(`eventTypes.${eventType}.keys must be an array`);
      continue;
    }
    for (let i = 0; i < eventConfig.keys.length; i++) {
      const keyDef = eventConfig.keys[i];
      errors.push(...validateKeyDef(eventType, keyDef, i));
    }
  }
  if (errors.length > 0) {
    throw new ConfigValidationError(errors);
  }
}

// src/personal-data.ts
var isEncrypted = (value) => {
  if (typeof value !== "object" || value === null) return false;
  const { $encrypted, key, subject } = value;
  return typeof $encrypted === "string" && typeof key === "string" && typeof subject === "string";
};
var PersonalData = class {
  constructor(config, keys, consistency) {
    __publicField(this, "keys", keys);
    __publicField(this, "rules");
    this.rules = new Map(
      Object.entries(config).map(([type, { subject, fields: names }]) => {
        const optional = (name) => name.endsWith("?");
        const fields = names.map((name) => optional(name) ? name.slice(0, -1) : name);
        for (const path of [subject, ...fields]) {
          const problem = validatePath(path);
          if (problem || !path.startsWith("data.")) {
            throw new Error(`personalData.${type}: "${path}" has to be a path like data.name`);
          }
        }
        const overlap = (a, b) => `${a}.`.startsWith(`${b}.`) || `${b}.`.startsWith(`${a}.`);
        const twice = fields.find((f, i) => fields.some((g, j) => i !== j && overlap(f, g)));
        if (twice) throw new Error(`personalData.${type}: "${twice}" is there twice`);
        const keys2 = consistency.eventTypes[type]?.keys ?? [];
        for (const path of [subject, ...keys2.flatMap((k) => k.path)]) {
          const field = fields.find((f) => overlap(f, path));
          if (field) {
            throw new Error(
              `personalData.${type}: "${field}" cannot be encrypted, because "${path}" is used as ${path === subject ? "subject" : "a key"}`
            );
          }
        }
        return [
          type,
          {
            subject: subject.split("."),
            key: keys2.find((k) => [k.path].flat()[0] === subject && !k.transform)?.name,
            fields: fields.map((name, i) => ({
              name,
              path: name.split("."),
              optional: optional(names[i])
            }))
          }
        ];
      })
    );
    if (this.rules.size > 0 && !keys)
      throw new Error("This storage cannot keep keys for personal data, give subjectKeys");
  }
  get hasRules() {
    return this.rules.size > 0;
  }
  async encrypt(events) {
    const result = [];
    const keyOf = this.keyring();
    for (const event of events) {
      if (findEncrypted(event.data).length > 0) {
        throw new Error(
          `${event.type}: an object with $encrypted, key and subject is reserved for personal data`
        );
      }
      const rule = this.rules.get(event.type);
      if (!rule) {
        result.push(event);
        continue;
      }
      result.push(
        await replace(
          event,
          rule.fields,
          async (value) => {
            if (value === void 0 || value === null) return value;
            const subject = subjectOf(event, rule.subject);
            if (subject === void 0) {
              throw new Error(
                `personalData.${event.type}: ${rule.subject.join(".")} has to say whose data it is`
              );
            }
            return encryptValue(value, subject, await keyOf(subject));
          },
          ({ name, optional }) => {
            if (optional) return;
            throw new Error(
              `personalData.${event.type}: the event has no ${name}. If it may be missing, write "${name}?"`
            );
          }
        )
      );
    }
    return result;
  }
  /** What belongs to a forgotten person becomes null. Needs no rules, only the keys */
  async decrypt(events) {
    const encrypted = events.map((event) => findEncrypted(event.data));
    const open = await this.opener(encrypted.flat());
    if (!open) return events;
    return Promise.all(
      events.map(
        async (event, i) => encrypted[i].length > 0 ? { ...event, data: await open(event.data) } : event
      )
    );
  }
  async forget(subject) {
    await this.keys.remove(subject);
  }
  /** Conditions that find all events with data of this person, or of everybody */
  conditions(subject) {
    return [...this.rules].map(
      ([type, { key }]) => subject !== void 0 && key ? { type, keys: [{ name: key, value: subject }] } : { type }
    );
  }
  /**
   * Stored events in which something is readable that the rules want encrypted: from before there was a rule, or with
   * the key of somebody else because the rule had another subject.
   */
  async encryptStored(events, only) {
    const changes = [];
    let withoutSubject = 0;
    const keyOf = this.keyring();
    for (const event of events) {
      const rule = this.rules.get(event.type);
      if (!rule) continue;
      const subject = subjectOf(event, rule.subject);
      if (only && only.subject !== subject) continue;
      let changed = false;
      let unknown = false;
      const { data } = await replace(event, rule.fields, async (value) => {
        if (value === void 0 || value === null) return value;
        if (isEncrypted(value) && value.subject === subject) return value;
        const open = await this.opener(findEncrypted(value));
        const plain = open ? await open(value) : value;
        if (plain === null) return value;
        if (subject === void 0) {
          unknown = true;
          return value;
        }
        changed = true;
        return only ? value : encryptValue(plain, subject, await keyOf(subject));
      });
      if (changed) changes.push({ position: event.position, data });
      if (unknown) withoutSubject++;
    }
    return { changes, withoutSubject };
  }
  /** The keys to encrypt with, each loaded or created once */
  keyring() {
    const known = /* @__PURE__ */ new Map();
    return async (subject) => {
      let key = known.get(subject);
      if (!key) {
        const stored = (await this.keys.load([subject])).get(subject) ?? await this.keys.create(subject, newKey());
        known.set(subject, key = { id: stored.id, crypto: await importKey(stored) });
      }
      return key;
    };
  }
  /** Replaces all these encrypted values in an object. undefined if there are none, or nobody has the keys */
  async opener(encrypted) {
    if (encrypted.length === 0 || !this.keys) return void 0;
    const keys = await this.keys.load([...new Set(encrypted.map((e) => e.subject))]);
    const imported = /* @__PURE__ */ new Map();
    const open = async (value) => {
      if (typeof value !== "object" || value === null) return value;
      if (Array.isArray(value)) return Promise.all(value.map(open));
      if (!isEncrypted(value)) {
        const entries = Object.entries(value).map(async ([k, v]) => [k, await open(v)]);
        return Object.fromEntries(await Promise.all(entries));
      }
      const key = keys.get(value.subject);
      if (!key || key.id !== value.key) return null;
      let crypto2 = imported.get(value.subject);
      if (!crypto2) imported.set(value.subject, crypto2 = importKey(key));
      return decryptValue(value.$encrypted, await crypto2);
    };
    return open;
  }
};
async function encryptStored(storage, personalData, { batchSize = 1e3, onProgress } = {}) {
  if (!storage.replaceData) throw new Error("This storage cannot replace the data of events");
  const result = { encrypted: 0, withoutSubject: 0 };
  const head = await storage.getLatestPosition();
  for await (const events of batches(storage, personalData.conditions(), batchSize)) {
    const { changes, withoutSubject } = await personalData.encryptStored(events);
    if (changes.length > 0) await storage.replaceData(changes);
    result.encrypted += changes.length;
    result.withoutSubject += withoutSubject;
    onProgress?.(events[events.length - 1].position, head);
  }
  return result;
}
async function countReadable(storage, personalData, subject) {
  let count = 0;
  for await (const events of batches(storage, personalData.conditions(subject), 1e3)) {
    count += (await personalData.encryptStored(events, { subject })).changes.length;
  }
  return count;
}
async function* batches(storage, conditions, size) {
  for (let position2 = 0n; ; ) {
    const events = await storage.query(conditions, position2, size);
    if (events.length > 0) yield events;
    if (events.length < size) return;
    position2 = events[events.length - 1].position;
  }
}
function subjectOf(event, path) {
  const value = path.reduce(
    (object, part) => object?.[part],
    event
  );
  return typeof value === "string" || typeof value === "number" ? String(value) : void 0;
}
function findEncrypted(value, found = []) {
  if (typeof value !== "object" || value === null) return found;
  if (isEncrypted(value)) found.push(value);
  else for (const part of Object.values(value)) findEncrypted(part, found);
  return found;
}
async function replace(object, fields, change, missing = () => {
}) {
  const walk = async (value, path, field) => {
    if (Array.isArray(value) && path.length > 0)
      return Promise.all(value.map((v) => walk(v, path, field)));
    if (path.length === 0 || isEncrypted(value)) return change(value);
    if (value === null || value === void 0) return value;
    const [first, ...rest] = path;
    if (typeof value !== "object" || !Object.hasOwn(value, first)) {
      missing(field);
      return value;
    }
    const inner = value[first];
    return { ...value, [first]: await walk(inner, rest, field) };
  };
  let result = object;
  for (const field of fields) result = await walk(result, field.path, field);
  return result;
}
function subtle() {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Personal data needs crypto.subtle. Browsers only have it on https pages and localhost"
    );
  }
  return globalThis.crypto.subtle;
}
var IV = 12;
var toBase64 = (bytes) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
var fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
var random = (length) => globalThis.crypto.getRandomValues(new Uint8Array(length));
var newKey = () => ({ id: toBase64(random(9)), key: toBase64(random(32)) });
var importKey = ({ key }) => subtle().importKey("raw", fromBase64(key), "AES-GCM", false, ["encrypt", "decrypt"]);
async function encryptValue(value, subject, { id: id2, crypto: crypto2 }) {
  const iv = random(IV);
  const text = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, crypto2, text));
  const both = new Uint8Array(IV + encrypted.length);
  both.set(iv);
  both.set(encrypted, IV);
  return { $encrypted: toBase64(both), key: id2, subject };
}
async function decryptValue(text, key) {
  const both = fromBase64(text);
  const plain = await subtle().decrypt(
    { name: "AES-GCM", iv: both.subarray(0, IV) },
    key,
    both.subarray(IV)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

// src/running.ts
var Running = class {
  constructor(work, describe, onError) {
    __publicField(this, "work", work);
    __publicField(this, "observed", false);
    __publicField(this, "failure");
    work.catch((error) => {
      this.failure = error;
      if (onError) return onError(error);
      if (!this.observed) {
        console.error(
          `[BoundlessDB] ${describe()} has ended because of an error. To handle this yourself, use onError or wait for done.`,
          error
        );
      }
    });
  }
  get done() {
    this.observed = true;
    return this.work;
  }
  /** The same without taking over responsibility for the error */
  get settled() {
    return this.work;
  }
  get error() {
    return this.failure;
  }
};

// src/subscription.ts
var RETRY_MAX_MS = 5e3;
async function* streamEvents(storage, query, { batchSize = 1e3 } = {}) {
  checkPositive("batchSize", batchSize);
  const head = await storage.getLatestPosition();
  let from = query.fromPosition;
  let left = query.limit ?? Number.POSITIVE_INFINITY;
  while (left > 0) {
    const size = Math.min(batchSize, left);
    const events = await storage.query(query.conditions, from, size, query.backwards);
    for (const event of events) {
      if (event.position > head) {
        if (query.backwards) continue;
        return;
      }
      yield event;
      left--;
    }
    if (events.length < size) return;
    from = events[events.length - 1].position;
  }
}
var Subscription = class {
  constructor(storage, query, options, beforeStart = async () => {
  }) {
    __publicField(this, "storage", storage);
    __publicField(this, "query", query);
    __publicField(this, "options", options);
    __publicField(this, "beforeStart", beforeStart);
    __publicField(this, "running");
    __publicField(this, "_position");
    __publicField(this, "stopped", false);
    __publicField(this, "pending", true);
    __publicField(this, "wake");
    checkPositive("batchSize", options.batchSize ?? 1e3);
    checkPositive("pollInterval", options.pollInterval ?? 1e3);
    this._position = query.fromPosition ?? 0n;
    this.running = new Running(
      this.run(),
      () => `The subscription at position ${this._position}`,
      options.onError
    );
  }
  /**
   * Resolves after stop(). Rejects if onEvents or onCaughtUp failed: the subscription ends then,
   * and its position still points before the events that could not be handled.
   */
  get done() {
    return this.running.done;
  }
  /** Why it has ended, undefined while everything is fine. For example for a health check */
  get error() {
    return this.running.error;
  }
  /** @internal Like done, but the error still has to be reported */
  get settled() {
    return this.running.settled;
  }
  /** Everything up to here has been handled */
  get position() {
    return this._position;
  }
  /**
   * Ends the subscription. The returned promise waits for a running onEvents,
   * so do not await it inside of onEvents.
   */
  stop() {
    this.stopped = true;
    this.wake?.();
    return this.running.settled;
  }
  async run() {
    await Promise.resolve();
    const stopListening = this.storage.onAppend(() => {
      this.pending = true;
      this.wake?.();
    });
    let failures = 0;
    let caughtUpAt;
    try {
      while (!this.stopped) {
        this.pending = false;
        let batch;
        try {
          await this.beforeStart();
          batch = await this.next();
          failures = 0;
        } catch (error) {
          if (this.stopped) return;
          if (isPermanent(error)) throw error;
          if (this.options.onReadError) this.options.onReadError(error);
          else if (failures === 0)
            console.warn("[BoundlessDB] Subscription cannot read, trying again:", error);
          await this.sleep(Math.min(100 * 2 ** failures++, RETRY_MAX_MS));
          continue;
        }
        if (this.stopped) return;
        if (batch.events.length > 0) {
          await this.options.onEvents(batch.events, batch.position);
        }
        this._position = batch.position;
        if (!batch.last) continue;
        if (caughtUpAt !== this._position) {
          caughtUpAt = this._position;
          await this.options.onCaughtUp?.(this._position);
        }
        if (!this.pending) await this.sleep(this.options.pollInterval ?? 1e3);
      }
    } finally {
      stopListening();
    }
  }
  async next() {
    const size = this.options.batchSize ?? 1e3;
    const head = await this.storage.getLatestPosition();
    if (head <= this._position) return { events: [], position: this._position, last: true };
    const events = await this.storage.queryChecked(this.query.conditions, this._position, size);
    const lastEvent = events.at(-1)?.position ?? 0n;
    if (events.length === size) return { events, position: lastEvent, last: false };
    return { events, position: lastEvent > head ? lastEvent : head, last: true };
  }
  sleep(ms) {
    if (this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        resolve();
      }
      this.wake = () => {
        this.wake = void 0;
        finish();
      };
    });
  }
};
function checkPositive(name, value) {
  if (!(value > 0)) throw new Error(`${name} must be greater than 0`);
}
var isPermanent = (error) => error instanceof Error && error.name === "ConfigMismatchError";

// src/projection.ts
var IDLE_GAP = 1000n;
var Projection = class {
  constructor(storage, definition, conditions, check) {
    __publicField(this, "storage", storage);
    __publicField(this, "definition", definition);
    __publicField(this, "conditions", conditions);
    __publicField(this, "check", check);
    __publicField(this, "name");
    __publicField(this, "version");
    __publicField(this, "states");
    __publicField(this, "subscription");
    __publicField(this, "running");
    __publicField(this, "stopping", false);
    __publicField(this, "wakeUp");
    /** Where it is, and where it is according to the database */
    __publicField(this, "current", 0n);
    __publicField(this, "saved", 0n);
    __publicField(this, "waiting", []);
    if (!storage.projections) {
      throw new Error("This storage does not support projections");
    }
    this.name = definition.name;
    this.version = definition.version ?? 1;
    if (!this.name) throw new Error("A projection needs a name");
    if (!Number.isInteger(this.version) || this.version < 1) {
      throw new Error("The version of a projection must be 1, 2, 3, \u2026");
    }
    this.states = storage.projections;
  }
  /** Builds what is missing and keeps up from then on */
  start() {
    if (this.running) throw new Error(`Projection "${this.name}" is already running`);
    this.stopping = false;
    this.running = new Running(
      this.run(),
      () => `Projection "${this.name}" at position ${this.current}`,
      this.definition.onError
    );
    return this;
  }
  /** Resolves after stop(), rejects if evolve or handle failed. The position is then before those events. */
  get done() {
    return this.running?.done ?? Promise.resolve();
  }
  /** Why it has ended, undefined while everything is fine. For example for a health check */
  get error() {
    return this.running?.error;
  }
  /** Waits for the running batch and remembers the position */
  async stop() {
    this.stopping = true;
    this.wakeUp?.();
    await this.subscription?.stop().catch(() => {
    });
    await this.running?.settled.catch(() => {
    });
    this.running = void 0;
  }
  /** Position up to which this process has built it */
  get position() {
    return this.current;
  }
  /**
   * Waits until it has seen this position, e.g. the one returned by append().
   * Without a position: until it has seen everything there is now.
   */
  async waitFor(position2, { timeout = 1e4 } = {}) {
    if (!this.running) throw new Error(`Projection "${this.name}" is not running`);
    const target = position2 ?? await this.storage.getLatestPosition();
    if (this.current >= target) return;
    await new Promise((resolve, reject) => {
      const entry = {
        position: target,
        resolve: () => (clearTimeout(timer), resolve()),
        reject: (e) => (clearTimeout(timer), reject(e))
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== entry);
        reject(
          new Error(
            `Projection "${this.name}" has not reached position ${target} after ${timeout} ms`
          )
        );
      }, timeout);
      this.waiting.push(entry);
    });
  }
  /** The stored state, or the one for a key. undefined if there is none yet. */
  async get(key = "") {
    return (await this.states.loadStates(this.name, this.version, [key])).get(key);
  }
  /** All states by key */
  async getAll() {
    return await this.states.loadStates(this.name, this.version);
  }
  async run() {
    try {
      while (!this.stopping) {
        await this.check();
        this.saved = this.current = await this.states.loadPosition(this.name, this.version);
        this.moved(this.current);
        let overtaken = false;
        const { batchSize, pollInterval } = this.definition;
        const subscription = new Subscription(
          this.storage,
          { conditions: this.conditions, fromPosition: this.current },
          {
            batchSize,
            pollInterval,
            onEvents: async (events, position2) => {
              if (await this.apply(events, position2)) return this.moved(position2);
              overtaken = true;
              void subscription.stop();
            },
            onCaughtUp: async (position2) => {
              if (overtaken) return;
              if (position2 - this.saved >= IDLE_GAP) await this.apply([], position2);
              this.moved(position2);
            }
          },
          this.check
        );
        this.subscription = subscription;
        if (this.stopping) void subscription.stop();
        await subscription.done;
        if (overtaken) await this.pause(pollInterval ?? 1e3);
        else if (this.current > this.saved) await this.apply([], this.current);
      }
      this.settle(new Error(`Projection "${this.name}" was stopped`));
    } catch (error) {
      this.settle(error);
      throw error;
    }
  }
  /** Returns false if the stored position is not where we left it */
  async apply(events, position2) {
    const { definition, name, version } = this;
    const states = /* @__PURE__ */ new Map();
    let handle;
    if ("handle" in definition) {
      if (events.length > 0) handle = (tx) => definition.handle(events, tx);
    } else if (events.length > 0) {
      const keyed = events.flatMap((event) => {
        const key = definition.key ? definition.key(event) : "";
        return key === void 0 ? [] : [{ key, event }];
      });
      const known = await this.states.loadStates(name, version, [
        ...new Set(keyed.map((k) => k.key))
      ]);
      for (const { key, event } of keyed) {
        const before = states.has(key) ? states.get(key) : known.get(key);
        states.set(
          key,
          definition.evolve(before === void 0 ? definition.init() : before, event)
        );
      }
    }
    const ok = await this.states.save({
      name,
      version,
      from: this.saved,
      to: position2,
      states,
      handle
    });
    if (ok) this.saved = position2;
    return ok;
  }
  moved(position2) {
    this.current = position2;
    const reached = this.waiting.filter((w) => w.position <= position2);
    this.waiting = this.waiting.filter((w) => w.position > position2);
    for (const w of reached) w.resolve();
  }
  settle(error) {
    for (const w of this.waiting.splice(0)) w.reject(error);
  }
  pause(ms) {
    if (this.stopping) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wakeUp = () => (clearTimeout(timer), resolve());
    });
  }
};

// src/query-builder.ts
var QueryBuilder = class {
  constructor(executor) {
    __publicField(this, "executor", executor);
    __publicField(this, "conditions", []);
    __publicField(this, "_fromPosition");
    __publicField(this, "_limit");
    __publicField(this, "_backwards", false);
  }
  /**
   * Match events by key(s). All keys must match (AND). A key that is not in the consistency config is an error.
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchKeys({ course: 'cs101' })
   * .matchKeys({ course: 'cs101', student: 'alice' })  // AND
   * ```
   */
  matchKeys(keys) {
    const entries = Object.entries(keys);
    if (entries.length === 0) {
      throw new Error(".matchKeys() requires at least one key");
    }
    this.conditions.push({
      keys: entries.map(([name, value]) => ({ name, value }))
    });
    return this;
  }
  /**
   * Match events of one or more types (OR within item).
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchType('CourseCreated')
   * .matchType('CourseCreated', 'CourseCancelled')
   * ```
   */
  matchType(...types) {
    if (types.length === 0) {
      throw new Error(".matchType() requires at least one type");
    }
    if (types.length === 1) {
      this.conditions.push({ type: types[0] });
    } else {
      this.conditions.push({ types });
    }
    return this;
  }
  /**
   * Match events of a given type where all keys match (AND).
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
   * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101', student: 'alice' })
   * .matchTypeAndKeys(['CourseCreated', 'CourseCancelled'], { course: 'cs101' })
   * ```
   */
  matchTypeAndKeys(type, keys) {
    const entries = Object.entries(keys);
    if (entries.length === 0) {
      throw new Error(".matchTypeAndKeys() requires at least one key");
    }
    const keyList = entries.map(([name, value]) => ({ name, value }));
    const types = Array.isArray(type) ? type : [type];
    if (types.length === 0) {
      throw new Error(".matchTypeAndKeys() requires at least one type");
    }
    if (types.length === 1) {
      this.conditions.push({ type: types[0], keys: keyList });
    } else {
      this.conditions.push({ types, keys: keyList });
    }
    return this;
  }
  /**
   * Shorthand for `.matchTypeAndKeys(type, { key: value })`.
   * @deprecated Use `.matchTypeAndKeys(type, { key: value })` instead.
   */
  matchTypeAndKey(type, key, value) {
    return this.matchTypeAndKeys(type, { [key]: value });
  }
  /**
   * Start reading after a specific position (the event at the position itself is not included).
   */
  fromPosition(position2) {
    this._fromPosition = position2;
    return this;
  }
  /**
   * Limit the number of events returned.
   */
  limit(count) {
    this._limit = count;
    return this;
  }
  /**
   * Read events in reverse order (newest first).
   *
   * @example
   * ```typescript
   * await store.all().backwards().limit(100).read();
   * ```
   */
  backwards() {
    this._backwards = true;
    return this;
  }
  /**
   * Execute the query and return results.
   */
  async read() {
    return this.executor.read(this.toQuery());
  }
  /**
   * Go through the results one by one, without holding them all in memory.
   * Ends at the last event the store had at the beginning.
   *
   * @example
   * ```typescript
   * for await (const event of store.query().matchType('OrderPlaced').stream()) { ... }
   * ```
   */
  stream(options) {
    return this.executor.stream(this.toQuery(), options);
  }
  /**
   * Read what is there, then receive new events as they are appended.
   *
   * @example
   * ```typescript
   * const subscription = store.query().matchKeys({ course: 'cs101' }).subscribe({
   *   onEvents: events => events.forEach(apply),
   *   onCaughtUp: () => render(),
   * });
   * await subscription.stop();
   * ```
   */
  subscribe(options) {
    if (this._backwards || this._limit !== void 0) {
      throw new Error(".subscribe() cannot be combined with .backwards() or .limit()");
    }
    const { conditions, fromPosition } = this.toQuery();
    return this.executor.subscribe({ conditions, fromPosition }, options);
  }
  /** The query as plain data, as read() takes it */
  toQuery() {
    return {
      conditions: [...this.conditions],
      fromPosition: this._fromPosition,
      limit: this._limit,
      backwards: this._backwards || void 0
    };
  }
};

// src/reader.ts
var EventReader = class {
  constructor(storage, config, personalData, upcast) {
    __publicField(this, "storage", storage);
    __publicField(this, "config", config);
    __publicField(this, "personalData", personalData);
    __publicField(this, "upcast", upcast);
  }
  async query(conditions, fromPosition, limit, backwards) {
    return this.toPublic(await this.storage.query(conditions, fromPosition, limit, backwards));
  }
  /**
   * For readers that go on for a long time: like query(), but notices if the key index was replaced meanwhile.
   * With the keys of another config it would simply find nothing, and that would look like no news.
   */
  async queryChecked(...query) {
    const events = await this.query(...query);
    const storage = this.storage;
    const stored = await storage.getConfigMark?.() ?? { hash: await storage.getConfigHash?.() };
    checkFit(stored, this.config);
    return events;
  }
  /** From how it is stored to how the application sees it */
  async toPublic(events) {
    events = await this.personalData.decrypt(events);
    const { upcast } = this;
    if (!upcast) return events;
    return events.map(
      (event) => Object.hasOwn(upcast, event.type) ? { ...event, data: upcast[event.type](event.data, event) } : event
    );
  }
  getLatestPosition() {
    return this.storage.getLatestPosition();
  }
  onAppend(listener) {
    return this.storage.onAppend?.(listener) ?? (() => {
    });
  }
  get projections() {
    return this.storage.projections;
  }
};

// src/event-store.ts
function generateUUID() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === "x" ? r : r & 3 | 8).toString(16);
  });
}
var EventStore = class {
  constructor(options) {
    __publicField(this, "storage");
    __publicField(this, "reader");
    __publicField(this, "keyExtractor");
    __publicField(this, "config");
    __publicField(this, "configMark");
    __publicField(this, "knownKeys");
    __publicField(this, "personalData");
    __publicField(this, "onOperation");
    __publicField(this, "configCheck");
    __publicField(this, "unconfiguredTypes", /* @__PURE__ */ new Set());
    __publicField(this, "subscriptions", /* @__PURE__ */ new Set());
    __publicField(this, "turns", new Turns());
    __publicField(this, "projections", /* @__PURE__ */ new Set());
    const { consistency } = options;
    validateConfig(consistency);
    this.storage = options.storage;
    this.config = consistency;
    this.configMark = markOf(consistency);
    this.knownKeys = new KnownKeys(consistency);
    this.onOperation = options.onOperation;
    this.keyExtractor = new KeyExtractor(this.config);
    this.personalData = new PersonalData(
      options.personalData ?? {},
      options.subjectKeys ?? this.storage.subjectKeys,
      consistency
    );
    this.reader = new EventReader(this.storage, this.configMark, this.personalData, options.upcast);
    this.checkConfigHash();
  }
  /**
   * Create a fluent query builder.
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryBuilder for chaining
   *
   * @example
   * ```typescript
   * const result = await store.query<CourseEvent>()
   *   .matchType('CourseCreated')
   *   .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
   *   .fromPosition(100n)
   *   .limit(50)
   *   .read();
   * ```
   */
  query() {
    return new QueryBuilder(this);
  }
  /**
   * Create a fluent query builder that reads all events (no type filter required).
   *
   * Returns the same QueryBuilder as `query()`, but does not require any
   * `.matchType()` or `.matchTypeAndKeys()` calls before `.read()`.
   * You can still use `.fromPosition()` and `.limit()` for pagination.
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryBuilder for chaining
   *
   * @example
   * ```typescript
   * // All events, paginated
   * const result = await store.all().fromPosition(0n).limit(1000).read();
   *
   * // All events (no filter)
   * const result = await store.all().read();
   * ```
   */
  all() {
    return new QueryBuilder(this);
  }
  /**
   * Read events matching a query
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryResult with typed events and consistency token
   *
   * @example
   * ```typescript
   * // Typed read
   * const result = await store.read<CartEvents>({
   *   conditions: [{ type: 'ProductItemAdded', key: 'cart', value: 'cart-123' }]
   * });
   *
   * // Untyped read (all events of type)
   * const result = await store.read({
   *   conditions: [{ type: 'ProductItemAdded' }]
   * });
   * ```
   */
  async read(query) {
    return this.observed(
      "read",
      () => this.readNow(query),
      (result) => ({ events: result.count })
    );
  }
  async readNow(query) {
    this.knownKeys.check(query.conditions);
    await this.ensureConfigMatches();
    const runQuery = () => this.reader.query(query.conditions, query.fromPosition, query.limit, query.backwards);
    let events = await runQuery();
    let latestPosition = 0n;
    if (events.length === 0) {
      latestPosition = await this.storage.getLatestPosition();
      if (latestPosition > 0n) {
        events = await runQuery();
      }
    }
    const position2 = events.length > 0 ? query.backwards ? events[0].position : events[events.length - 1].position : latestPosition;
    return new QueryResult(events, position2, query.conditions);
  }
  /**
   * Read any number of events without holding them all in memory.
   * Ends at the last event the store had at the beginning.
   *
   * @example
   * ```typescript
   * for await (const event of store.stream({ conditions: [] })) { ... }
   * ```
   */
  async *stream(query, options) {
    this.knownKeys.check(query.conditions);
    await this.ensureConfigMatches();
    yield* streamEvents(this.reader, query, options);
  }
  /**
   * Read what is there, then receive new events as they are appended.
   * Easier through `store.query().subscribe()`.
   */
  subscribe(query, options) {
    this.knownKeys.check(query.conditions);
    const subscription = new Subscription(
      this.reader,
      query,
      options,
      () => this.ensureConfigMatches()
    );
    this.subscriptions.add(subscription);
    const forget2 = () => void this.subscriptions.delete(subscription);
    subscription.settled.then(forget2, forget2);
    return subscription;
  }
  /**
   * Read, decide and append in one call. After a conflict it decides again, with the events of the others.
   *
   * @example
   * ```typescript
   * await store.execute<CourseEvent, { enrolled: number }>({
   *   query: q => q.matchKeys({ course: 'cs101' }),
   *   init: () => ({ enrolled: 0 }),
   *   evolve: (state, event) =>
   *     event.type === 'StudentSubscribed' ? { enrolled: state.enrolled + 1 } : state,
   *   decide: state => {
   *     if (state.enrolled >= 30) throw new Error('Course is full');
   *     return [{ type: 'StudentSubscribed', data: { courseId: 'cs101', studentId: 'alice' } }];
   *   },
   * });
   * ```
   */
  execute(command, options) {
    return executeCommand(
      {
        toQuery: (build) => build(new QueryBuilder(this)).toQuery(),
        read: (query) => this.read(query),
        append: (events, condition, o) => this.append(events, condition, o),
        hasEvent: (id2) => {
          if (!this.storage.hasEvent)
            throw new Error("This storage does not support commands with an id");
          return this.storage.hasEvent(id2);
        },
        turns: this.turns,
        takeSharedTurn: this.storage.takeTurn?.bind(this.storage),
        matches: (condition, event) => this.couldMatch(condition, event),
        snapshots: this.storage.projections,
        configHash: this.configMark.hash
      },
      command,
      options
    );
  }
  couldMatch(condition, event) {
    const normalized = normalizeCondition(condition);
    if ("type" in normalized && normalized.type !== event.type) return false;
    if ("types" in normalized && !normalized.types.includes(event.type)) return false;
    if (!hasKeys(normalized)) return true;
    try {
      const keys = this.keyExtractor.extract(event);
      return normalized.keys.every((k) => keys.some((x) => x.name === k.name && x.value === k.value));
    } catch {
      return true;
    }
  }
  /** Forget the snapshots of a kind, or only its versions below the given one */
  async removeSnapshots(name, options = {}) {
    await this.storage.projections?.remove(SNAPSHOT_PREFIX + name, options.below);
  }
  projection(definition) {
    const all = new QueryBuilder(this);
    const { conditions } = (definition.query?.(all) ?? all).toQuery();
    this.knownKeys.check(conditions);
    const projection = new Projection(
      this.reader,
      definition,
      conditions,
      () => this.ensureConfigMatches()
    );
    this.projections.add(projection);
    return projection;
  }
  /**
   * Forget position and state of a projection, or only its versions below the given one.
   * Stop it first in all processes. Your own tables are not touched.
   */
  async removeProjection(name, options = {}) {
    await this.storage.projections?.remove(name, options.below);
  }
  /**
   * Append events with optional consistency check
   *
   * @typeParam E - Event type for type checking
   * @param events Events to append
   * @param condition Consistency check - can be:
   *   - null: Skip consistency check (optimistic first write)
   *   - AppendCondition: { position, conditions } from a previous read
   * @returns AppendResult on success, ConflictResult on conflict
   *
   * @example
   * ```typescript
   * // With appendCondition from read
   * const result = await store.read<CartEvents>({ conditions: [...] });
   * await store.append<CartEvents>([newEvent], result.appendCondition);
   *
   * // Without consistency check (first write)
   * await store.append<CartEvents>([newEvent], null);
   * ```
   */
  async append(events, condition, options = {}) {
    return this.observed(
      "append",
      () => this.appendNow(events, condition, options),
      (result) => result.conflict ? { events: 0, conflict: true } : { events: events.length }
    );
  }
  async observed(kind, work, describe) {
    if (!this.onOperation) return work();
    const start = performance.now();
    const report = (rest) => {
      try {
        this.onOperation({ kind, durationMs: performance.now() - start, ...rest });
      } catch {
      }
    };
    try {
      const result = await work();
      report({ conflict: false, ...describe(result) });
      return result;
    } catch (error) {
      report({ events: 0, conflict: false, error });
      throw error;
    }
  }
  async appendNow(events, condition, options) {
    for (const part of condition ? condition.parts ?? [condition] : [])
      this.knownKeys.check(part.failIfEventsMatch);
    await this.ensureConfigMatches();
    if (events.length === 0) {
      const position2 = await this.storage.getLatestPosition();
      return {
        conflict: false,
        position: position2,
        appendCondition: createAppendCondition(condition?.failIfEventsMatch ?? [], position2)
      };
    }
    this.warnAboutUnconfiguredTypes(events);
    const keysPerEvent = events.map((event) => this.keyExtractor.extract(event));
    const now = /* @__PURE__ */ new Date();
    const complete = events.map((event) => ({
      id: event.id ?? generateUUID(),
      type: event.type,
      data: event.data,
      metadata: event.metadata,
      timestamp: now
    }));
    const eventsToStore = await this.personalData.encrypt(complete);
    const storageCondition = condition !== null ? {
      failIfEventsMatch: condition.failIfEventsMatch,
      after: condition.after ?? 0n,
      parts: condition.parts?.map((p) => ({ ...p, after: p.after ?? 0n }))
    } : null;
    const result = await this.storage.appendWithCondition(
      eventsToStore,
      keysPerEvent,
      storageCondition,
      { configHash: this.configMark.hash, config: this.configMark, tx: options.tx }
    );
    if (result.conflicting) {
      const latestPosition = [
        result.conflicting[result.conflicting.length - 1].position,
        ...(condition?.parts ?? []).map((p) => p.after ?? 0n)
      ].reduce((a, b) => a > b ? a : b);
      return {
        conflict: true,
        conflictingEvents: await this.reader.toPublic(result.conflicting),
        appendCondition: createAppendCondition(condition?.failIfEventsMatch ?? [], latestPosition)
      };
    }
    const newConditions = this.buildConditionsFromEvents(events, condition);
    return {
      conflict: false,
      position: result.position,
      appendCondition: createAppendCondition(newConditions, result.position)
    };
  }
  /**
   * Makes the personal data of a person unreadable, in all events and for good. What happened stays.
   * Needs `personalData` in the options of the store.
   *
   * Afterwards the fields are null. Projections and snapshots that contain personal data have to be built again.
   *
   * @returns How many events of this person still have readable data, because they were stored before there was a rule
   * for it. If it is not 0, run `encryptPersonalData()` and then `forget()` again.
   */
  async forget(subject) {
    if (!this.personalData.hasRules) throw new Error("The store has no personalData to forget");
    await this.ensureConfigMatches();
    await this.personalData.forget(subject);
    return { unencrypted: await countReadable(this.storage, this.personalData, subject) };
  }
  /**
   * Encrypts personal data in events that were stored before there was a rule for it. This is the only thing that
   * changes stored events, so it only happens when you call it. Start all processes with the new rules before.
   *
   * It can run while the application is used, and be interrupted and started again. Backups keep the old data.
   */
  async encryptPersonalData(options) {
    if (!this.personalData.hasRules) throw new Error("The store has no personalData to encrypt");
    return encryptStored(this.storage, this.personalData, options);
  }
  /**
   * Get the underlying storage (for advanced use cases)
   */
  getStorage() {
    return this.storage;
  }
  /**
   * Stop all projections and subscriptions and close the storage
   */
  async close() {
    await Promise.allSettled([...this.projections].map((p) => p.stop()));
    await Promise.allSettled([...this.subscriptions].map((s) => s.stop()));
    await this.storage.close();
  }
  /**
   * Compare the config with the one the key index was built with.
   * Works with any storage that implements fitConfig, or getConfigHash/setConfigHash.
   * Throws directly for sync storages. For async ones (PostgresStorage, SqlJsStorage) the result waits in configCheck.
   */
  checkConfigHash() {
    const result = this.fitConfig();
    if (!result) return;
    this.configCheck = result;
    this.configCheck.catch(() => {
    });
  }
  fitConfig() {
    if (this.storage.fitConfig) return this.storage.fitConfig(this.configMark);
    const storage = this.storage;
    if (typeof storage.getConfigHash !== "function" || typeof storage.setConfigHash !== "function") {
      return;
    }
    const compare = (hash2) => {
      if (hash2 === null) return storage.setConfigHash(this.configMark.hash);
      checkFit({ hash: hash2 }, this.configMark);
    };
    const hash = storage.getConfigHash();
    return hash && typeof hash.then === "function" ? hash.then(compare) : compare(hash);
  }
  /**
   * Wait for the check of an async storage. A mismatch stays an error, anything else
   * (storage not initialized yet, connection lost) is tried again on the next call.
   */
  async ensureConfigMatches() {
    if (!this.configCheck) return;
    try {
      await this.configCheck;
    } catch (error) {
      if (error instanceof ConfigMismatchError) throw error;
      this.checkConfigHash();
      await this.configCheck;
    }
  }
  /**
   * Events of a type missing in the config get no keys, so queries and conflict checks by key never see them.
   * That is easy to overlook, so say it once per type. Types without keys are declared with `keys: []`.
   */
  warnAboutUnconfiguredTypes(events) {
    for (const { type } of events) {
      if (Object.hasOwn(this.config.eventTypes, type) || this.unconfiguredTypes.has(type)) continue;
      this.unconfiguredTypes.add(type);
      console.warn(
        `[BoundlessDB] Event type "${type}" is not in the consistency config: it is stored without keys, so matchKeys() and conflict checks by key will not find it. Add it to the config, with "keys: []" if it has none on purpose.`
      );
    }
  }
  /**
   * Build conditions that cover the appended events
   * Used to create the appendCondition returned after append
   */
  buildConditionsFromEvents(events, originalCondition) {
    const conditions = /* @__PURE__ */ new Map();
    if (originalCondition !== null) {
      if (originalCondition.failIfEventsMatch.length === 0) {
        return [];
      }
      for (const cond of originalCondition.failIfEventsMatch) {
        const normalized = normalizeCondition(cond);
        const keysStr = hasKeys(normalized) ? normalized.keys.map((k) => `${k.name}:${k.value}`).sort().join("|") : "";
        const typeStr = "type" in normalized ? normalized.type : "types" in normalized ? normalized.types.join("|") : "*";
        conditions.set(`${typeStr}:${keysStr}`, normalized);
      }
    }
    for (const event of events) {
      const extractedKeys = this.keyExtractor.extract(event);
      for (const extracted of extractedKeys) {
        const cond = {
          type: event.type,
          key: extracted.name,
          value: extracted.value
        };
        const dedupKey = `${cond.type}:${extracted.name}:${extracted.value}`;
        conditions.set(dedupKey, cond);
      }
    }
    return Array.from(conditions.values());
  }
};
function createEventStore(options) {
  return new EventStore(options);
}

// src/storage/matches.ts
function hasAllKeys(event, keys) {
  return keys.every(
    (required) => event.keys.some((key) => key.name === required.name && key.value === required.value)
  );
}
function matches(event, cond) {
  if (isKeyOnlyCondition(cond)) return hasAllKeys(event, cond.keys);
  if (isMultiTypeConstrainedCondition(cond)) {
    return cond.types.includes(event.type) && hasAllKeys(event, cond.keys);
  }
  if (isMultiTypeCondition(cond)) return cond.types.includes(event.type);
  if (event.type !== cond.type) return false;
  return !hasKeys(cond) || hasAllKeys(event, cond.keys);
}

// src/storage/append-signal.ts
var AppendSignal = class {
  constructor() {
    __publicField(this, "listeners", /* @__PURE__ */ new Set());
  }
  /** Returns a function that stops listening */
  listen(listener) {
    const own = () => listener();
    this.listeners.add(own);
    return () => void this.listeners.delete(own);
  }
  get size() {
    return this.listeners.size;
  }
  fire() {
    for (const listener of this.listeners) listener();
  }
};

// src/storage/subject-keys.ts
var MemorySubjectKeys = class {
  constructor() {
    __publicField(this, "keys", /* @__PURE__ */ new Map());
  }
  async load(subjects) {
    return new Map(subjects.filter((s) => this.keys.has(s)).map((s) => [s, this.keys.get(s)]));
  }
  async create(subject, key) {
    if (!this.keys.has(subject)) this.keys.set(subject, key);
    return this.keys.get(subject);
  }
  async remove(subject) {
    this.keys.delete(subject);
  }
};
var SqliteSubjectKeys = class {
  constructor(open) {
    __publicField(this, "open", open);
  }
  async load(subjects) {
    const db = await this.open();
    const rows = subjects.flatMap(
      (s) => db.all("SELECT subject, id, key FROM boundless_subject_keys WHERE subject = ?", [s])
    );
    return toMap(rows);
  }
  async create(subject, { id: id2, key }) {
    const db = await this.open();
    db.run("INSERT OR IGNORE INTO boundless_subject_keys (subject, id, key) VALUES (?, ?, ?)", [
      subject,
      id2,
      key
    ]);
    return (await this.load([subject])).get(subject);
  }
  async remove(subject) {
    const db = await this.open();
    db.run("DELETE FROM boundless_subject_keys WHERE subject = ?", [subject]);
    db.all("PRAGMA wal_checkpoint(TRUNCATE)", []);
  }
};
var toMap = (rows) => new Map(rows.map((r) => [r.subject, { id: r.id, key: r.key }]));

// src/storage/projections.ts
var CLEAR_PROJECTIONS = "DELETE FROM boundless_projections; DELETE FROM boundless_projection_states;";
var MemoryProjections = class {
  constructor() {
    __publicField(this, "positions", /* @__PURE__ */ new Map());
    /** Kept as JSON, so it behaves like the databases and nobody can change a stored state */
    __publicField(this, "states", /* @__PURE__ */ new Map());
    __publicField(this, "last", Promise.resolve());
  }
  async loadPosition(name, version) {
    return this.positions.get(id(name, version)) ?? 0n;
  }
  async loadStates(name, version, keys) {
    const all = this.states.get(id(name, version)) ?? /* @__PURE__ */ new Map();
    const wanted = keys ?? [...all.keys()].sort();
    return new Map(
      wanted.filter((k) => all.has(k)).map((k) => [k, JSON.parse(all.get(k))])
    );
  }
  /** One after the other, like transactions on the same row */
  save(update) {
    const result = this.last.then(() => this.saveNow(update));
    this.last = result.catch(() => {
    });
    return result;
  }
  async saveNow({ name, version, from, to, states, handle }) {
    const own = id(name, version);
    if ((this.positions.get(own) ?? 0n) !== from) return false;
    await handle?.(void 0);
    let all = this.states.get(own);
    if (!all) this.states.set(own, all = /* @__PURE__ */ new Map());
    for (const [key, state] of states) {
      if (state === void 0) all.delete(key);
      else all.set(key, JSON.stringify(state));
    }
    this.positions.set(own, to);
    return true;
  }
  async remove(name, belowVersion = Number.POSITIVE_INFINITY) {
    for (const key of [...this.positions.keys()]) {
      const [n, v] = JSON.parse(key);
      if (n !== name || v >= belowVersion) continue;
      this.positions.delete(key);
      this.states.delete(key);
    }
  }
  clear() {
    this.positions.clear();
    this.states.clear();
  }
};
var id = (name, version) => JSON.stringify([name, version]);
var SqliteProjections = class {
  constructor(open) {
    __publicField(this, "open", open);
  }
  async loadPosition(name, version) {
    return position(await this.open(), name, version);
  }
  async loadStates(name, version, keys) {
    const db = await this.open();
    const sql = "SELECT key, state FROM boundless_projection_states WHERE name = ? AND version = ?";
    const rows = keys ? keys.flatMap((key) => db.all(`${sql} AND key = ?`, [name, version, key])) : db.all(`${sql} ORDER BY key`, [name, version]);
    return new Map(rows.map((r) => [r.key, JSON.parse(r.state)]));
  }
  async save({ name, version, from, to, states, handle }) {
    const db = await this.open();
    db.run("BEGIN IMMEDIATE", []);
    try {
      if (position(db, name, version) !== from) {
        db.run("ROLLBACK", []);
        return false;
      }
      const result = handle?.(db.tx);
      if (result && typeof result.then === "function") {
        result.catch(() => {
        });
        throw new Error(`Projection "${name}": handle() has to be synchronous with SQLite`);
      }
      for (const [key, state] of states) {
        if (state === void 0) {
          db.run(
            "DELETE FROM boundless_projection_states WHERE name = ? AND version = ? AND key = ?",
            [name, version, key]
          );
        } else {
          db.run("INSERT OR REPLACE INTO boundless_projection_states VALUES (?, ?, ?, ?)", [
            name,
            version,
            key,
            JSON.stringify(state)
          ]);
        }
      }
      db.run("INSERT OR REPLACE INTO boundless_projections VALUES (?, ?, ?)", [
        name,
        version,
        Number(to)
      ]);
      db.run("COMMIT", []);
      return true;
    } catch (error) {
      db.run("ROLLBACK", []);
      throw error;
    }
  }
  async remove(name, belowVersion) {
    const db = await this.open();
    for (const table of ["boundless_projections", "boundless_projection_states"]) {
      db.run(`DELETE FROM ${table} WHERE name = ? AND version < ?`, [
        name,
        belowVersion ?? Number.MAX_SAFE_INTEGER
      ]);
    }
  }
};
var position = (db, name, version) => BigInt(
  db.all("SELECT position FROM boundless_projections WHERE name = ? AND version = ?", [
    name,
    version
  ])[0]?.position ?? 0
);

// src/storage/interface.ts
var conditionParts = (condition) => condition.parts ?? [condition];
function combineConflicts(found) {
  if (found.length === 1) return found[0];
  const byPosition = new Map(found.flat().map((e) => [BigInt(e.position), e]));
  return [...byPosition].sort(([a], [b]) => a < b ? -1 : 1).map(([, e]) => e);
}
function refuseTransaction(options, storage) {
  if (options?.tx !== void 0)
    throw new Error(`${storage} cannot append in a transaction of the application`);
}

// src/storage/memory.ts
function clamp(position2, max) {
  if (position2 <= 0n) return 0;
  return position2 >= BigInt(max) ? max : Number(position2);
}
function lowerBound(list2, min) {
  let low = 0;
  let high = list2.length;
  while (low < high) {
    const middle = low + high >> 1;
    if (list2[middle] < min) low = middle + 1;
    else high = middle;
  }
  return low;
}
function push(map, key, index) {
  const list2 = map.get(key);
  if (!list2) map.set(key, [index]);
  else if (list2[list2.length - 1] !== index) list2.push(index);
}
var copy = (value) => value === void 0 ? value : JSON.parse(JSON.stringify(value));
var InMemoryStorage = class {
  constructor() {
    __publicField(this, "events", []);
    __publicField(this, "nextPosition", 1n);
    __publicField(this, "ids", /* @__PURE__ */ new Set());
    __publicField(this, "signal", new AppendSignal());
    __publicField(this, "projections", new MemoryProjections());
    __publicField(this, "subjectKeys", new MemorySubjectKeys());
    /** Where in events each type and each key value occurs. Without it every query scans all events. */
    __publicField(this, "typeIndex", /* @__PURE__ */ new Map());
    __publicField(this, "keyIndex", /* @__PURE__ */ new Map());
  }
  onAppend(listener) {
    return this.signal.listen(listener);
  }
  async appendWithCondition(eventsToStore, keys, condition, options) {
    refuseTransaction(options, "InMemoryStorage");
    if (eventsToStore.length !== keys.length) {
      throw new Error("Events and keys arrays must have the same length");
    }
    if (eventsToStore.length === 0) {
      const position2 = await this.getLatestPosition();
      return { position: position2 };
    }
    if (condition !== null) {
      const conflictingEvents = combineConflicts(
        conditionParts(condition).map((p) => this.querySync(p.failIfEventsMatch, p.after))
      );
      if (conflictingEvents.length > 0) {
        return { conflicting: conflictingEvents };
      }
    }
    const copies = eventsToStore.map((e) => ({ data: copy(e.data), metadata: copy(e.metadata) }));
    const ids = eventsToStore.map((e) => e.id);
    if (new Set(ids).size < ids.length || ids.some((id2) => this.ids.has(id2)))
      throw new DuplicateEventError();
    for (const id2 of ids) this.ids.add(id2);
    let lastPosition = 0n;
    for (let i = 0; i < eventsToStore.length; i++) {
      const event = eventsToStore[i];
      const eventKeys = keys[i];
      const position2 = this.nextPosition++;
      const stored = {
        id: event.id,
        type: event.type,
        data: copies[i].data,
        metadata: copies[i].metadata,
        timestamp: event.timestamp,
        position: position2,
        keys: eventKeys
      };
      this.addToIndexes(stored, this.events.length);
      this.events.push(stored);
      lastPosition = position2;
    }
    this.signal.fire();
    return { position: lastPosition };
  }
  async query(conditions, fromPosition, limit, backwards) {
    return this.querySync(conditions, fromPosition, limit, backwards);
  }
  /**
   * Synchronous query, also used for the conflict check in appendWithCondition
   */
  querySync(conditions, fromPosition, limit, backwards) {
    const total = this.events.length;
    const start = backwards || fromPosition === void 0 ? 0 : clamp(fromPosition, total);
    const end = backwards && fromPosition !== void 0 ? clamp(fromPosition - 1n, total) : total;
    let indexes;
    if (conditions.length === 0) {
      indexes = Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
    } else {
      const matching = /* @__PURE__ */ new Set();
      for (const condition of conditions.map(normalizeCondition)) {
        for (const candidates of this.candidates(condition)) {
          for (let i = lowerBound(candidates, start); i < candidates.length; i++) {
            const index = candidates[i];
            if (index >= end) break;
            if (!matching.has(index) && matches(this.events[index], condition)) matching.add(index);
          }
        }
      }
      indexes = [...matching].sort((a, b) => a - b);
    }
    if (backwards) indexes.reverse();
    if (limit !== void 0) indexes = indexes.slice(0, limit);
    return indexes.map((index) => {
      const { keys: _keys, ...event } = this.events[index];
      return event;
    });
  }
  /**
   * Ascending index lists that together contain every event the condition can match.
   * May contain too many events, never too few: matches() has the final say.
   */
  candidates(condition) {
    const { type, types, keys } = condition;
    const wanted = types ?? (type !== void 0 ? [type] : void 0);
    const byType = wanted?.map((t) => this.typeIndex.get(t) ?? []);
    if (keys && keys.length > 0) {
      const byKey = keys.map((key) => this.keyIndex.get(key.name)?.get(key.value) ?? []).reduce((a, b) => b.length < a.length ? b : a);
      const typeCount = byType?.reduce((n, list2) => n + list2.length, 0) ?? Infinity;
      return byType && typeCount < byKey.length ? byType : [byKey];
    }
    return byType ?? [this.events.map((_, i) => i)];
  }
  addToIndexes(event, index) {
    push(this.typeIndex, event.type, index);
    this.addKeysToIndex(event.keys, index);
  }
  addKeysToIndex(keys, index) {
    for (const { name, value } of keys) {
      let values = this.keyIndex.get(name);
      if (!values) this.keyIndex.set(name, values = /* @__PURE__ */ new Map());
      push(values, value, index);
    }
  }
  rebuildKeyIndex() {
    this.keyIndex.clear();
    this.events.forEach((event, i) => this.addKeysToIndex(event.keys, i));
  }
  async hasEvent(id2) {
    return this.ids.has(id2);
  }
  async getLatestPosition() {
    if (this.events.length === 0) {
      return 0n;
    }
    return this.events[this.events.length - 1].position;
  }
  async replaceData(changes) {
    const byPosition = new Map(
      changes.map((c) => [c.position, copy(c.data)])
    );
    this.events = this.events.map(
      (event) => byPosition.has(event.position) ? { ...event, data: byPosition.get(event.position) } : event
    );
  }
  async close() {
  }
  /**
   * Get all events (internal/test use only)
   * Note: Kept as public for test convenience, but not part of public API contract
   */
  getAllEvents() {
    return this.events.map(({ keys: _keys, ...event }) => event);
  }
  /**
   * Clear all events (for testing)
   */
  clear() {
    this.events = [];
    this.ids.clear();
    this.nextPosition = 1n;
    this.typeIndex.clear();
    this.keyIndex.clear();
  }
  /** Same as reindexBatch(), like the other storages */
  async reindex(extractKeys, options) {
    return this.reindexBatch(extractKeys, options);
  }
  /**
   * Batch-based reindex for in-memory storage.
   * Since everything is in memory, no batching needed — just re-extracts all keys.
   */
  reindexBatch(extractKeys, options) {
    const onProgress = options?.onProgress;
    const startTime = Date.now();
    let totalKeys = 0;
    for (let i = 0; i < this.events.length; i++) {
      const internal = this.events[i];
      const event = {
        id: internal.id,
        type: internal.type,
        data: internal.data,
        metadata: internal.metadata,
        timestamp: internal.timestamp,
        position: internal.position
      };
      const keys = extractKeys(event);
      internal.keys = keys;
      totalKeys += keys.length;
      if (onProgress) {
        onProgress(i + 1, this.events.length);
      }
    }
    this.rebuildKeyIndex();
    return { events: this.events.length, keys: totalKeys, durationMs: Date.now() - startTime };
  }
};

// src/storage/sqljs.ts
var import_sql = __toESM(require_sql_wasm_browser(), 1);

// src/storage/query.ts
var SQLITE = {
  placeholder: () => "?",
  // In SQLite CROSS JOIN means: from left to right
  eventAt: (p) => `CROSS JOIN events e ON e.position = ${p}.position`
};
var COLUMNS = ["position", "event_id", "event_type", "data", "metadata", "timestamp"];
function buildQuery({ conditions, fromPosition, limit, backwards, typeInKeys }, { placeholder, eventAt }) {
  const params = [];
  const param = (value) => placeholder(params.push(value));
  const list2 = (values) => values.map(param).join(", ");
  const after = (p) => fromPosition === void 0 ? "" : ` AND ${p} ${backwards ? "<" : ">"} ${param(fromPosition.toString())}`;
  const order = (p) => ` ORDER BY ${p} ${backwards ? "DESC" : "ASC"}`;
  const cut = () => limit === void 0 ? "" : ` LIMIT ${param(limit)}`;
  const branch = (sql, p) => limit === void 0 ? sql : `SELECT * FROM (${sql}${order(p)}${cut()}) AS part`;
  const columns = COLUMNS.join(", ");
  const normalized = conditions.map(normalizeCondition);
  const typesOf2 = (c) => "types" in c ? c.types : "type" in c ? [c.type] : [];
  if (!normalized.some(hasKeys)) {
    const types = [...new Set(normalized.flatMap(typesOf2))];
    if (types.length > 1 && limit !== void 0) {
      const parts = types.map(
        (type2) => branch(
          `SELECT ${columns} FROM events WHERE event_type = ${param(type2)}${after("position")}`,
          "position"
        )
      );
      return {
        sql: `SELECT ${columns} FROM (${parts.join(" UNION ALL ")}) AS parts${order("position")}${cut()}`,
        params
      };
    }
    const type = types.length > 0 ? `event_type IN (${list2(types)})` : "1 = 1";
    return {
      sql: `SELECT ${columns} FROM events WHERE ${type}${after("position")}${order("position")}${cut()}`,
      params
    };
  }
  const positions = normalized.flatMap((condition) => {
    const types = typesOf2(condition);
    if (!hasKeys(condition)) {
      return types.map(
        (type) => branch(
          `SELECT position FROM events WHERE event_type = ${param(type)}${after("position")}`,
          "position"
        )
      );
    }
    const perKey = condition.keys.map(({ name, value }) => {
      const key = `k.key_name = ${param(name)} AND k.key_value = ${param(value)}`;
      if (types.length === 0)
        return `SELECT k.position FROM event_keys k WHERE ${key}${after("k.position")}`;
      if (typeInKeys) {
        return `SELECT k.position FROM event_keys k WHERE ${key} AND k.event_type IN (${list2(types)})${after("k.position")}`;
      }
      return `SELECT k.position FROM event_keys k ${eventAt("k")} WHERE ${key} AND e.event_type IN (${list2(types)})${after("k.position")}`;
    });
    if (perKey.length === 1) return [branch(perKey[0], "k.position")];
    return [branch(`SELECT position FROM (${perKey.join(" INTERSECT ")}) AS all_keys`, "position")];
  });
  const found = positions.length === 1 ? positions[0] : positions.join(" UNION ");
  return {
    sql: `SELECT ${COLUMNS.map((c) => `e.${c}`).join(", ")} FROM (${found}) AS p ${eventAt("p")}${order("p.position")}${cut()}`,
    params
  };
}

// src/storage/schema.ts
var SQLITE_KEY_TABLE = (name) => `CREATE TABLE ${name} (
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  position INTEGER NOT NULL,
  event_type TEXT,
  PRIMARY KEY (key_name, key_value, position)
) WITHOUT ROWID`;
var SQLITE_KEY_TRIGGER = `CREATE TRIGGER IF NOT EXISTS event_keys_type AFTER INSERT ON event_keys
WHEN NEW.event_type IS NULL
BEGIN
  UPDATE event_keys SET event_type = (SELECT event_type FROM events WHERE position = NEW.position)
  WHERE key_name = NEW.key_name AND key_value = NEW.key_value AND position = NEW.position;
END`;
var CONVERT_UP_TO = 1e5;
var SQLITE_STEPS = [
  `
-- Events (Append-Only Log)
CREATE TABLE IF NOT EXISTS events (
  position INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  data TEXT NOT NULL,
  metadata TEXT,
  timestamp TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Consistency Key Index (populated by store on write)
CREATE TABLE IF NOT EXISTS event_keys (
  position INTEGER NOT NULL REFERENCES events(position),
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  PRIMARY KEY (position, key_name, key_value)
);

-- Metadata (for config hash, etc.)
CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Indices for fast queries
CREATE INDEX IF NOT EXISTS idx_event_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_key ON event_keys(key_name, key_value);
CREATE INDEX IF NOT EXISTS idx_key_position ON event_keys(key_name, key_value, position);
`,
  // Projections
  `
CREATE TABLE IF NOT EXISTS boundless_projections (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (name, version)
);
CREATE TABLE IF NOT EXISTS boundless_projection_states (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  key TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (name, version, key)
) WITHOUT ROWID;
`,
  (db) => {
    if (Number(db.value("SELECT MAX(position) FROM events") ?? 0) > CONVERT_UP_TO) return;
    db.exec(SQLITE_KEY_TABLE("event_keys_new"));
    db.exec(
      `INSERT INTO event_keys_new (key_name, key_value, position, event_type)
       SELECT k.key_name, k.key_value, k.position, e.event_type
       FROM event_keys k JOIN events e ON e.position = k.position`
    );
    db.exec("DROP TABLE event_keys");
    db.exec("ALTER TABLE event_keys_new RENAME TO event_keys");
    db.exec(SQLITE_KEY_TRIGGER);
  },
  // Keys for personal data
  `CREATE TABLE boundless_subject_keys (
  subject TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  key TEXT NOT NULL
)`
];
var SchemaVersionError = class extends Error {
  constructor(found, known) {
    super(
      `The database has schema version ${found}, this version of BoundlessDB knows ${known}. Update BoundlessDB.`
    );
    this.name = "SchemaVersionError";
  }
};
function migrateSqlite(db) {
  const versionOf = () => db.value("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'metadata'") ? Number(db.value("SELECT value FROM metadata WHERE key = 'schema_version'") ?? 0) : 0;
  const known = SQLITE_STEPS.length;
  if (versionOf() === known) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    const version = versionOf();
    if (version > known) throw new SchemaVersionError(version, known);
    for (const step of SQLITE_STEPS.slice(version)) {
      if (typeof step === "string") db.exec(step);
      else step(db);
    }
    db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('schema_version', '${known}')`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// src/storage/rebuild.ts
var NEXT = "event_keys_next";
var forget = `DELETE FROM metadata WHERE key IN ('reindex_position', 'reindex_config')`;
function* rebuildSqlite(db, extract, { batchSize = 1e4, onProgress, configHash = "" } = {}) {
  const started = Date.now();
  const hash = configHash.replace(/'/g, "''");
  let keys = 0;
  const transaction = (work) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  const head = () => Number(db.value("SELECT MAX(position) FROM events") ?? 0);
  const step = (after) => {
    const events2 = db.events(after, batchSize);
    for (const event of events2) {
      for (const key of extract(event)) {
        db.insertKey(NEXT, key, event);
        keys++;
      }
    }
    return events2.length > 0 ? Number(events2[events2.length - 1].position) : void 0;
  };
  let position2 = transaction(() => {
    const same = db.value("SELECT value FROM metadata WHERE key = 'reindex_config'") === configHash;
    const there = db.value(`SELECT name FROM sqlite_master WHERE name = '${NEXT}'`);
    if (same && there) {
      return Number(db.value("SELECT value FROM metadata WHERE key = 'reindex_position'") ?? 0);
    }
    db.exec(`DROP TABLE IF EXISTS ${NEXT}`);
    db.exec(SQLITE_KEY_TABLE(NEXT));
    db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('reindex_config', '${hash}')`);
    db.exec("INSERT OR REPLACE INTO metadata (key, value) VALUES ('reindex_position', '0')");
    return 0;
  });
  const progress = () => {
    const done = Number(db.value(`SELECT COUNT(*) FROM events WHERE position <= ${position2}`));
    onProgress?.(done, Number(db.value("SELECT COUNT(*) FROM events")));
  };
  while (head() - position2 > batchSize) {
    const next = transaction(() => {
      const last = step(position2);
      if (last !== void 0) {
        db.exec(`UPDATE metadata SET value = '${last}' WHERE key = 'reindex_position'`);
      }
      return last;
    });
    if (next === void 0) break;
    position2 = next;
    if (onProgress) progress();
    yield;
  }
  transaction(() => {
    for (let last = step(position2); last !== void 0; last = step(position2)) position2 = last;
    db.exec("DROP TABLE event_keys");
    db.exec(`ALTER TABLE ${NEXT} RENAME TO event_keys`);
    db.exec(SQLITE_KEY_TRIGGER);
    if (configHash) {
      db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', '${hash}')`);
    }
    db.exec(forget);
  });
  const events = Number(db.value("SELECT COUNT(*) FROM events"));
  if (events > 0 && onProgress) progress();
  return { events, keys, durationMs: Date.now() - started };
}

// src/storage/sqljs.ts
var SQLJS_VERSION = "1.14.1";
var SECURE_DELETE = "PRAGMA secure_delete = ON";
var SqlJsStorage = class {
  constructor(options = {}) {
    __publicField(this, "db", null);
    __publicField(this, "initPromise");
    __publicField(this, "signal", new AppendSignal());
    __publicField(this, "typeInKeys", true);
    __publicField(this, "sync", async () => {
      const db = await this.ensureInitialized();
      return {
        all: (sql, params) => {
          const [result] = db.exec(sql, params);
          if (!result) return [];
          const columns = result.columns ?? result.lc;
          return result.values.map((row) => Object.fromEntries(row.map((v, i) => [columns[i], v])));
        },
        run: (sql, params) => db.run(sql, params),
        tx: db
      };
    });
    __publicField(this, "projections", new SqliteProjections(this.sync));
    __publicField(this, "subjectKeys", new SqliteSubjectKeys(this.sync));
    this.initPromise = this.initialize(options);
  }
  onAppend(listener) {
    return this.signal.listen(listener);
  }
  async appendWithCondition(eventsToStore, keys, condition, options = {}) {
    refuseTransaction(options, "SqlJsStorage");
    const db = await this.ensureInitialized();
    if (eventsToStore.length !== keys.length) {
      throw new Error("Events and keys arrays must have the same length");
    }
    if (eventsToStore.length === 0) {
      const position2 = await this.getLatestPosition();
      return { position: position2 };
    }
    let lastPosition = 0n;
    db.run("BEGIN TRANSACTION");
    try {
      checkAppend(toStoredMark(this.rows(db, CONFIG_ROWS)), options, eventsToStore);
      if (condition !== null) {
        const conflictingEvents = combineConflicts(
          conditionParts(condition).map((p) => this.querySync(db, p.failIfEventsMatch, p.after))
        );
        if (conflictingEvents.length > 0) {
          db.run("ROLLBACK");
          return { conflicting: conflictingEvents };
        }
      }
      const escapeSql = (s) => {
        if (s === null) return "NULL";
        return "'" + s.replace(/'/g, "''") + "'";
      };
      for (let i = 0; i < eventsToStore.length; i++) {
        const event = eventsToStore[i];
        const eventKeys = keys[i];
        const eventId2 = String(event.id);
        const eventType = String(event.type);
        const eventData = JSON.stringify(event.data);
        const eventMeta = event.metadata ? JSON.stringify(event.metadata) : null;
        const eventTime = event.timestamp.toISOString();
        if (!eventId2 || eventId2 === "undefined" || eventId2 === "null") {
          throw new Error(`[SqlJsStorage] Invalid event ID: "${eventId2}"`);
        }
        const sql = `INSERT INTO events (event_id, event_type, data, metadata, timestamp)
           VALUES (${escapeSql(eventId2)}, ${escapeSql(eventType)}, ${escapeSql(eventData)}, ${escapeSql(eventMeta)}, ${escapeSql(eventTime)})`;
        db.run(sql);
        const result = db.exec("SELECT last_insert_rowid() as position");
        const position2 = BigInt(result[0].values[0][0]);
        lastPosition = position2;
        for (const key of eventKeys) {
          this.insertKey(db, "event_keys", key, BigInt(position2), eventType);
        }
      }
      db.run("COMMIT");
    } catch (error) {
      db.run("ROLLBACK");
      throw asDuplicate(error);
    }
    this.signal.fire();
    return { position: lastPosition };
  }
  async query(conditions, fromPosition, limit, backwards) {
    const db = await this.ensureInitialized();
    return this.querySync(db, conditions, fromPosition, limit, backwards);
  }
  querySync(db, conditions, fromPosition, limit, backwards) {
    const { sql, params } = buildQuery(
      { conditions, fromPosition, limit, backwards, typeInKeys: this.typeInKeys },
      SQLITE
    );
    return this.rows(db, sql, params).map((row) => this.rowToEvent(row));
  }
  rows(db, sql, params = []) {
    const [result] = db.exec(sql, params);
    if (!result) return [];
    const columns = result.columns ?? result.lc;
    return result.values.map((row) => Object.fromEntries(row.map((v, i) => [columns[i], v])));
  }
  insertKey(db, table, key, position2, type) {
    const withType = this.typeInKeys || table !== "event_keys";
    db.run(
      `INSERT INTO ${table} (key_name, key_value, position${withType ? ", event_type" : ""})
       VALUES (?, ?, ?${withType ? ", ?" : ""})`,
      [key.name, key.value, Number(position2), ...withType ? [type] : []]
    );
  }
  hasTypeInKeys(db) {
    return db.exec("SELECT 1 FROM pragma_table_info('event_keys') WHERE name = 'event_type'").length > 0;
  }
  async hasEvent(id2) {
    const db = await this.ensureInitialized();
    return db.exec("SELECT 1 FROM events WHERE event_id = ?", [id2]).length > 0;
  }
  async getLatestPosition() {
    const db = await this.ensureInitialized();
    const result = db.exec("SELECT MAX(position) as pos FROM events");
    if (result.length === 0 || result[0].values[0][0] === null) {
      return 0n;
    }
    return BigInt(result[0].values[0][0]);
  }
  async replaceData(changes) {
    const db = await this.ensureInitialized();
    db.run("BEGIN TRANSACTION");
    try {
      for (const { position: position2, data } of changes) {
        db.run("UPDATE events SET data = ? WHERE position = ?", [
          JSON.stringify(data),
          Number(position2)
        ]);
      }
      db.run("COMMIT");
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
  }
  async close() {
    await this.initPromise;
    this.db?.close();
    this.db = null;
  }
  /**
   * Clear all data (for testing)
   */
  async clear() {
    const db = await this.ensureInitialized();
    db.run("DELETE FROM event_keys");
    db.run("DELETE FROM events");
    db.run("DELETE FROM sqlite_sequence WHERE name IN ('events', 'event_keys')");
    db.run(CLEAR_PROJECTIONS);
    db.run("DELETE FROM boundless_subject_keys");
  }
  /**
   * Export database as Uint8Array for persistence
   */
  async export() {
    const db = await this.ensureInitialized();
    const bytes = db.export();
    db.run(SECURE_DELETE);
    return bytes;
  }
  // --- Internal Helper Methods ---
  /**
   * Get stored config hash
   */
  async getConfigHash() {
    const db = await this.ensureInitialized();
    const result = db.exec("SELECT value FROM metadata WHERE key = 'config_hash'");
    if (result.length === 0 || result[0].values.length === 0) {
      return null;
    }
    return result[0].values[0][0];
  }
  async getConfigMark() {
    return toStoredMark(this.rows(await this.ensureInitialized(), CONFIG_ROWS));
  }
  /** There is only this connection, and nothing in here waits */
  async fitConfig(own) {
    const db = await this.ensureInitialized();
    const stored = toStoredMark(this.rows(db, CONFIG_ROWS));
    const { store, without } = planFit(stored, own);
    if (!store) return;
    const exists = (type) => db.exec("SELECT 1 FROM events WHERE event_type = ? LIMIT 1", [type]).length > 0;
    if (without.some(exists)) throw new ConfigMismatchError(stored.hash, own.hash);
    db.run(
      "INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', ?), ('config_types', ?)",
      [own.hash, JSON.stringify(own)]
    );
  }
  /**
   * Set config hash
   */
  async setConfigHash(hash) {
    if (!hash) {
      console.warn("[SqlJsStorage] setConfigHash called with empty hash, skipping");
      return;
    }
    const db = await this.ensureInitialized();
    const escapedHash = hash.replace(/'/g, "''");
    db.run(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', '${escapedHash}')`);
  }
  // --- Metadata Methods ---
  /**
   * Builds the key index anew while the application goes on reading and appending.
   */
  async reindex(extractKeys, options) {
    const db = await this.ensureInitialized();
    const steps = rebuildSqlite(
      {
        exec: (sql) => db.run(sql),
        value: (sql) => db.exec(sql)[0]?.values[0]?.[0] ?? void 0,
        events: (after, limit) => this.rows(
          db,
          `SELECT position, event_id, event_type, data, metadata, timestamp
             FROM events WHERE position > ${after} ORDER BY position LIMIT ${limit}`
        ).map((row) => this.rowToEvent(row)),
        insertKey: (table, key, event) => this.insertKey(db, table, key, event.position, event.type)
      },
      extractKeys,
      options
    );
    for (; ; ) {
      const { done, value } = steps.next();
      if (done) {
        this.typeInKeys = this.hasTypeInKeys(db);
        return value;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  /** Same as reindex() */
  reindexBatch(extractKeys, options) {
    return this.reindex(extractKeys, options);
  }
  async initialize(options) {
    const SQL = await (0, import_sql.default)({
      locateFile: (file) => {
        if (options.wasmUrl) return options.wasmUrl;
        return `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/${file}`;
      }
    });
    if (options.data) {
      this.db = new SQL.Database(new Uint8Array(options.data));
    } else {
      this.db = new SQL.Database();
    }
    const db = this.db;
    db.run(SECURE_DELETE);
    migrateSqlite({
      exec: (sql) => db.run(sql),
      value: (sql) => db.exec(sql)[0]?.values[0]?.[0]
    });
    this.typeInKeys = this.hasTypeInKeys(db);
  }
  async ensureInitialized() {
    await this.initPromise;
    if (!this.db) {
      throw new Error("Database not initialized");
    }
    return this.db;
  }
  rowToEvent(row) {
    return {
      id: row.event_id,
      type: row.event_type,
      data: JSON.parse(row.data),
      metadata: row.metadata ? JSON.parse(row.metadata) : void 0,
      timestamp: new Date(row.timestamp),
      position: BigInt(row.position)
    };
  }
};
export {
  ConfigMismatchError,
  ConfigValidationError,
  DuplicateEventError,
  EventStore,
  InMemoryStorage,
  KeyExtractionError,
  KeyExtractor,
  Projection,
  QueryResult,
  SqlJsStorage,
  Subscription,
  TooManyConflictsError,
  UnknownKeyError,
  createEventStore,
  hasKeys,
  hashConfig,
  isConflict,
  isConstrainedCondition,
  isKeyOnlyCondition,
  isMultiKeyCondition,
  isMultiTypeCondition,
  isMultiTypeConstrainedCondition,
  mergeConditions,
  normalizeCondition,
  validateConfig
};
//# sourceMappingURL=boundless.browser.js.map
