/**
 * Cliente REST Supabase 100% imune ao proxy institucional UFJF (POST-only).
 * - Leituras utilizam GET.
 * - Escritas, atualizações e inativações (soft-delete) utilizam exclusivamente POST
 *   (Prefer: resolution=merge-duplicates ou /rest/v1/rpc/*).
 * - ZERO chamadas HTTP PATCH ou DELETE.
 * - Detecta automaticamente ausência das tabelas v2_* (404 / PGRST205 / 42P01)
 *   para operar em Modo Pré-visualização Local sem quebrar o login compartilhado.
 */

export const SUPABASE_URL = 'https://ctjntgierhsjxuwkiyzz.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN0am50Z2llcmhzanh1d2tpeXp6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwNDA3NzQsImV4cCI6MjA4NDYxNjc3NH0.NnEUMEQkhJXV2816-h2k1ElhjmkSWJ-mYfnu_hs8CL8';

class PostOnlySupabaseClient {
    constructor(url, key) {
        this.url = url.replace(/\/$/, '');
        this.key = key;
        this.previewMode = false;
        this.lastError = null;
        this._listeners = new Set();
    }

    onPreviewModeChange(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    setPreviewMode(flag) {
        if (this.previewMode !== Boolean(flag)) {
            this.previewMode = Boolean(flag);
            this._listeners.forEach(fn => {
                try { fn(this.previewMode); } catch (_) {}
            });
        }
    }

    _headers(extra = {}) {
        return {
            apikey: this.key,
            Authorization: `Bearer ${this.key}`,
            'Content-Type': 'application/json',
            ...extra
        };
    }

    _isMissingTableError(status, body) {
        const text = typeof body === 'string' ? body : JSON.stringify(body || {});
        if (body?.code === 'PGRST202' || text.includes('PGRST202')) return false;
        if (status === 404) return true;
        return text.includes('PGRST205') || text.includes('42P01') || text.includes('does not exist');
    }

    async _request(path, options = {}) {
        const method = (options.method || 'GET').toUpperCase();
        if (method === 'PATCH' || method === 'DELETE') {
            throw new Error(`Operação HTTP bloqueada pela política POST-only: ${method}`);
        }
        const isV2Table = path.startsWith('v2_') || path.startsWith('rpc/v2_mark_') || path.startsWith('rpc/v2_set_');
        let res;
        try {
            res = await fetch(`${this.url}/rest/v1/${path}`, {
                method,
                headers: this._headers(options.headers || {}),
                body: options.body !== undefined ? JSON.stringify(options.body) : undefined
            });
        } catch (err) {
            if (isV2Table) {
                this.setPreviewMode(true);
            }
            return {
                data: null,
                error: {
                    status: 0,
                    code: 'NETWORK_ERROR',
                    message: err?.message || 'Falha de rede ao consultar Supabase',
                    missingTable: false,
                    networkError: true
                }
            };
        }

        const text = await res.text();
        let parsed = null;
        try {
            parsed = text ? JSON.parse(text) : null;
        } catch {
            parsed = text;
        }

        if (!res.ok) {
            if (isV2Table && this._isMissingTableError(res.status, parsed)) {
                this.setPreviewMode(true);
            }
            const errMsg = (parsed && parsed.message) ? parsed.message : (typeof parsed === 'string' ? parsed : `HTTP ${res.status}`);
            return {
                data: null,
                error: {
                    status: res.status,
                    code: parsed?.code || String(res.status),
                    message: errMsg,
                    missingTable: this._isMissingTableError(res.status, parsed)
                }
            };
        }

        return { data: parsed, error: null };
    }

    /**
     * Consulta via GET
     * @param {string} table
     * @param {string} queryString ex: 'select=*&order=created_at.desc'
     */
    async select(table, queryString = 'select=*') {
        const cleanQuery = queryString.startsWith('?') ? queryString.slice(1) : queryString;
        return this._request(`${table}?${cleanQuery}`, { method: 'GET' });
    }

    /**
     * Inserção via POST
     */
    async insert(table, rows) {
        const payload = Array.isArray(rows) ? rows : [rows];
        return this._request(table, {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: payload
        });
    }

    /**
     * Inserção ou atualização granular via POST + Prefer: resolution=merge-duplicates
     */
    async upsert(table, rows, onConflict = '') {
        const payload = Array.isArray(rows) ? rows : [rows];
        const query = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
        return this._request(`${table}${query}`, {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: payload
        });
    }

    /**
     * Atualização granular via POST (usa upsert parcial/completo com on_conflict)
     */
    async updateByUpsert(table, rowWithPrimaryKey, onConflict = 'id') {
        return this.upsert(table, [rowWithPrimaryKey], onConflict);
    }

    /**
     * Inativação lógica via POST (zero DELETE)
     */
    async softDelete(table, id, patch = { active: false }, pkField = 'id') {
        return this.upsert(table, [{ [pkField]: id, ...patch }], pkField);
    }

    /**
     * Execução de função RPC via POST
     */
    async rpc(fnName, params = {}) {
        return this._request(`rpc/${fnName}`, {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: params
        });
    }
}

export const supabaseClient = new PostOnlySupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY);
