// Session helper — stores JWT and user payload in localStorage.

const auth = (() => {
    const TOKEN_KEY = 'aeronetb_token';
    const USER_KEY  = 'aeronetb_user';

    return {
        setSession(token, user) {
            localStorage.setItem(TOKEN_KEY, token);
            localStorage.setItem(USER_KEY, JSON.stringify(user));
        },
        getToken() {
            return localStorage.getItem(TOKEN_KEY);
        },
        getUser() {
            const raw = localStorage.getItem(USER_KEY);
            if (!raw) return null;
            try { return JSON.parse(raw); } catch { return null; }
        },
        /** @param {string} permission */
        can(permission) {
            const u = this.getUser();
            return !!(u && u.permissions && u.permissions.includes(permission));
        },
        /** @param {string[]} permissions */
        canAny(permissions) {
            const u = this.getUser();
            if (!u || !u.permissions) return false;
            return permissions.some(p => u.permissions.includes(p));
        },
        /** @param {string} role */
        hasRole(role) {
            const u = this.getUser();
            return !!(u && u.roles && u.roles.includes(role));
        },
        clear() {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
        },
        logout() {
            this.clear();
            location.href = 'login.html';
        }
    };
})();
