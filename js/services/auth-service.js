/**
 * Serviço de Autenticação e Permissões — Secretaria Virtual IAD v2.0
 * - Reaproveita a tabela compartilhada `secretaria_usuarios` e a chave de sessão
 *   `secretaria_usuario_logado_v1` (compatível com Requisições DFD).
 * - Allowlist explícita para perfil Administrador da Secretaria.
 * - Todas as escritas/moderações usam POST (insert / upsert / rpc).
 */

import { supabaseClient } from './supabase-client.js';
import { normalizeStr } from '../utils/dom.js';

export const SESSION_KEY = 'secretaria_usuario_logado_v1';

/**
 * Regra explícita de administrador da Secretaria:
 * true SOMENTE quando user.is_admin === true || setor === 'secretaria' || cargo === 'secretaria'
 */
export function isSecretariaAdmin(user) {
    if (!user || typeof user !== 'object') return false;
    return (
        user.is_admin === true ||
        normalizeStr(user.setor) === 'secretaria' ||
        normalizeStr(user.cargo) === 'secretaria'
    );
}

export function getUserRoleLabel(user) {
    if (!user) return 'Visitante';
    if (isSecretariaAdmin(user)) {
        return user.is_admin === true ? 'Administrador (Secretaria)' : 'Secretaria';
    }
    return user.cargo || 'Usuário Simples';
}

export function isLocalDemoEnabled(previewMode, hostname = '') {
    const host = String(hostname || '').trim().toLowerCase();
    return previewMode === true || host === '127.0.0.1' || host === 'localhost';
}

export function createDemoUser(role) {
    if (role === 'admin') {
        return {
            id: 'demo-admin',
            nome: 'Secretaria Demonstração',
            email: 'secretaria.demo@iad.ufjf.br',
            siape: 'DEMO-000',
            cargo: 'Secretaria',
            setor: 'Secretaria',
            status: 'aprovado',
            is_admin: true,
            is_demo: true
        };
    }
    return {
        id: 'demo-docente',
        nome: 'Docente Demonstração',
        email: 'docente.demo@iad.ufjf.br',
        siape: 'DEMO-001',
        cargo: 'Docente',
        setor: 'Departamento de Artes e Design',
        status: 'aprovado',
        is_admin: false,
        is_demo: true
    };
}

export async function hashSenhaSHA256(senha) {
    if (!senha) return '';
    const trimmed = String(senha).trim();
    try {
        if (typeof crypto !== 'undefined' && crypto.subtle) {
            const msgUint8 = new TextEncoder().encode(trimmed);
            const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
            return Array.from(new Uint8Array(hashBuffer))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');
        }
    } catch (_) {}

    // Fallback determinístico em ambientes sem crypto.subtle
    let hash = 0;
    for (let i = 0; i < trimmed.length; i++) {
        hash = (hash << 5) - hash + trimmed.charCodeAt(i);
        hash |= 0;
    }
    return 'fallback_' + Math.abs(hash);
}

/**
 * Gera senha temporária legível (ex: IAD-4K7M9P) evitando caracteres ambíguos (0/O, 1/I/L).
 */
export function generateTemporaryPassword(length = 8) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const count = Math.max(6, Number(length) || 8);
    let body = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(count);
        crypto.getRandomValues(bytes);
        for (let i = 0; i < count; i++) {
            body += alphabet[bytes[i] % alphabet.length];
        }
    } else {
        for (let i = 0; i < count; i++) {
            body += alphabet[Math.floor(Math.random() * alphabet.length)];
        }
    }
    return `IAD-${body.slice(0, 4)}-${body.slice(4)}`;
}

export const authService = {
    SESSION_KEY,

    obterSessao() {
        try {
            const str = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
            if (!str) return null;
            const parsed = JSON.parse(str);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    },

    salvarSessao(usuario, manterConectado = true) {
        if (!usuario) return;
        const seguro = { ...usuario };
        delete seguro.senha_hash;
        const json = JSON.stringify(seguro);
        sessionStorage.setItem(SESSION_KEY, json);
        if (manterConectado) {
            localStorage.setItem(SESSION_KEY, json);
        } else {
            localStorage.removeItem(SESSION_KEY);
        }
    },

    logout() {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem('secretaria_session_user');
    },

    async login(identificador, senha, manterConectado = true) {
        const idRaw = String(identificador || '').trim();
        const passRaw = String(senha || '');

        if (!idRaw || !passRaw) {
            return { success: false, message: 'Preencha seu E-mail institucional ou SIAPE e a senha.' };
        }

        const idLower = idRaw.toLowerCase();
        const senhaHash = await hashSenhaSHA256(passRaw);

        const orFilter = `or=(email.ilike.${encodeURIComponent(idLower)},siape.ilike.${encodeURIComponent(idRaw)})`;
        const { data, error } = await supabaseClient.select('secretaria_usuarios', `select=*&${orFilter}&limit=1`);

        if (error) {
            return {
                success: false,
                message: 'Erro ao consultar o servidor de autenticação. Verifique sua conexão.'
            };
        }

        const usuario = Array.isArray(data) && data.length > 0 ? data[0] : null;
        if (!usuario) {
            return {
                success: false,
                message: 'Usuário não encontrado. Verifique seu e-mail/SIAPE ou solicite cadastro na aba "Solicitar Acesso".'
            };
        }

        if (usuario.senha_hash !== senhaHash) {
            return { success: false, message: 'Senha incorreta. Tente novamente.' };
        }

        if (usuario.status === 'pendente') {
            return {
                success: false,
                pendente: true,
                message: 'Seu cadastro foi enviado e está AGUARDANDO APROVAÇÃO pela Secretaria do IAD.'
            };
        }

        if (usuario.status === 'rejeitado') {
            return {
                success: false,
                rejeitado: true,
                message: 'Seu cadastro foi recusado pela administração. Em caso de dúvida, contate a Secretaria do IAD.'
            };
        }

        if (usuario.status !== 'aprovado') {
            return {
                success: false,
                message: `Conta indisponível (status atual: ${usuario.status}).`
            };
        }

        this.salvarSessao(usuario, manterConectado);
        return {
            success: true,
            usuario: this.obterSessao()
        };
    },

    async cadastrarUsuario({ nome, email, siape, cargo, setor, senha }) {
        if (!nome || !email || !siape || !senha) {
            return { success: false, message: 'Preencha todos os campos obrigatórios (*).' };
        }
        if (String(senha).length < 6) {
            return { success: false, message: 'A senha deve ter no mínimo 6 caracteres.' };
        }

        const emailLimpo = String(email).trim().toLowerCase();
        const siapeLimpo = String(siape).trim();

        const checkFilter = `or=(email.eq.${encodeURIComponent(emailLimpo)},siape.eq.${encodeURIComponent(siapeLimpo)})`;
        const { data: existentes } = await supabaseClient.select('secretaria_usuarios', `select=id,email,siape&${checkFilter}`);
        if (Array.isArray(existentes) && existentes.length > 0) {
            return {
                success: false,
                message: 'Já existe um cadastro com este E-mail ou Matrícula/SIAPE.'
            };
        }

        const senhaHash = await hashSenhaSHA256(senha);
        const now = new Date().toISOString();

        const novoUsuario = {
            nome: String(nome).trim(),
            email: emailLimpo,
            siape: siapeLimpo,
            senha_hash: senhaHash,
            cargo: cargo || 'Docente',
            setor: setor || 'Departamento de Artes e Design',
            status: 'pendente',
            is_admin: false,
            created_at: now,
            updated_at: now
        };

        const { error } = await supabaseClient.insert('secretaria_usuarios', novoUsuario);
        if (error) {
            return {
                success: false,
                message: `Não foi possível enviar o cadastro: ${error.message}`
            };
        }

        return {
            success: true,
            message: 'Cadastro solicitado com sucesso! A Secretaria do IAD analisará e liberará seu acesso.'
        };
    },

    async listarUsuarios() {
        const { data, error } = await supabaseClient.select(
            'secretaria_usuarios',
            'select=id,nome,email,siape,cargo,setor,status,is_admin,created_at,updated_at&order=created_at.desc'
        );
        if (error || !Array.isArray(data)) return [];
        return data;
    },

    async aprovarUsuario(userId) {
        const res = await supabaseClient.rpc('aprovar_usuario_secretaria', { user_id: userId });
        if (!res.error) return { success: true };
        return { success: false, error: res.error };
    },

    async rejeitarUsuario(userId) {
        const res = await supabaseClient.rpc('rejeitar_usuario_secretaria', { user_id: userId });
        if (!res.error) return { success: true };
        return { success: false, error: res.error };
    },

    async alternarAdmin(userId, tornarAdmin) {
        const res = await supabaseClient.rpc('v2_alternar_admin_usuario', {
            user_id: userId,
            tornar_admin: Boolean(tornarAdmin)
        });
        if (!res.error) return { success: true };
        return { success: false, error: res.error };
    },

    async excluirUsuario(userId) {
        if (!userId) {
            return { success: false, error: { message: 'ID de usuário inválido.' } };
        }
        const res = await supabaseClient.rpc('v2_excluir_usuario_secretaria', { user_id: userId });
        if (!res.error) return { success: true };
        const msg = res.error?.message || '';
        const isMissingRpc = res.error?.status === 404 || res.error?.missingTable || /v2_excluir_usuario_secretaria|PGRST202|42883/i.test(msg);
        return {
            success: false,
            missingRpc: isMissingRpc,
            error: isMissingRpc
                ? { ...res.error, message: 'Função RPC v2_excluir_usuario_secretaria ainda não aplicada no Supabase. Execute sql/02_v2_auth_and_rls.sql.' }
                : res.error
        };
    },

    async resetarSenhaUsuario(userId, novaSenha) {
        if (!userId) {
            return { success: false, error: { message: 'ID de usuário inválido.' } };
        }
        const trimmed = String(novaSenha || '').trim();
        if (trimmed.length < 6) {
            return { success: false, error: { message: 'A nova senha deve ter no mínimo 6 caracteres.' } };
        }
        const novaSenhaHash = await hashSenhaSHA256(trimmed);
        const res = await supabaseClient.rpc('v2_resetar_senha_usuario', {
            user_id: userId,
            nova_senha_hash: novaSenhaHash
        });
        if (!res.error) return { success: true };

        const msg = res.error?.message || '';
        const isMissingRpc = res.error?.status === 404 || res.error?.missingTable || /v2_resetar_senha_usuario|PGRST202|42883/i.test(msg);
        return {
            success: false,
            missingRpc: isMissingRpc,
            error: isMissingRpc
                ? { ...res.error, message: 'Função RPC v2_resetar_senha_usuario ainda não aplicada no Supabase. Execute sql/02_v2_auth_and_rls.sql.' }
                : res.error
        };
    },

    async alterarPropriaSenha(usuarioAtual, senhaAtual, novaSenha) {
        if (!usuarioAtual?.id) {
            return { success: false, error: { message: 'Sessão inválida para alteração de senha.' } };
        }
        const curTrimmed = String(senhaAtual || '').trim();
        const nextTrimmed = String(novaSenha || '').trim();
        if (!curTrimmed || nextTrimmed.length < 6) {
            return { success: false, error: { message: 'Informe a senha atual e uma nova senha com no mínimo 6 caracteres.' } };
        }
        const { data, error } = await supabaseClient.select(
            'secretaria_usuarios',
            `select=id,senha_hash&id=eq.${encodeURIComponent(usuarioAtual.id)}&limit=1`
        );
        if (error) {
            return { success: false, error: { message: 'Erro ao validar a senha atual no servidor.' } };
        }
        const row = Array.isArray(data) && data[0] ? data[0] : null;
        const curHash = await hashSenhaSHA256(curTrimmed);
        if (!row || row.senha_hash !== curHash) {
            return { success: false, error: { message: 'A senha atual informada está incorreta.' } };
        }
        return this.resetarSenhaUsuario(usuarioAtual.id, nextTrimmed);
    }
};
