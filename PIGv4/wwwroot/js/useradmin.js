// User Management page: rows from /UserAdmin/List, actions are sml reactive buttons (SRBs)
import "/js/sml/smlReactiveButton.js";

const api = {
    async get(url) {
        const r = await fetch(url, { headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error("Could not load users (HTTP " + r.status + ")");
        return r.json();
    },
    async post(action, body) {
        let r;
        try {
            r = await fetch("/UserAdmin/" + action, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify(body)
            });
        } catch (e) { return { error: "Network error. Please try again." }; }
        let data = {};
        try { data = await r.json(); } catch (e) { }
        if (!r.ok) return { error: data.error || ("Request failed (HTTP " + r.status + ")") };
        return data;
    }
};

const userAdmin = {
    users: [],
    current: null,

    async init() {
        this.passwordModal = new bootstrap.Modal(document.getElementById("userPasswordModal"));
        this.nameModal = new bootstrap.Modal(document.getElementById("userNameModal"));
        document.getElementById("userPasswordSave").addEventListener("click", () => this.savePassword());
        document.getElementById("userNameSave").addEventListener("click", () => this.saveDisplayName());
        document.getElementById("userPasswordConfirm").addEventListener("keydown", e => { if (e.key === "Enter") this.savePassword(); });
        document.getElementById("userNameInput").addEventListener("keydown", e => { if (e.key === "Enter") this.saveDisplayName(); });
        document.getElementById("userPasswordModal").addEventListener("shown.bs.modal", () => document.getElementById("userPasswordNew").focus());
        document.getElementById("userNameModal").addEventListener("shown.bs.modal", () => document.getElementById("userNameInput").focus());
        try {
            this.users = await api.get("/UserAdmin/List");
            this.render();
        } catch (e) {
            document.getElementById("userAdminBody").innerHTML = "";
            this.status(e.message, false);
        }
    },

    status(message, ok) {
        const el = document.getElementById("userAdminStatus");
        el.className = "mt-2 alert py-1 px-2 mb-0 " + (ok ? "alert-success" : "alert-danger");
        el.textContent = message;
        clearTimeout(this._statusTimer);
        this._statusTimer = setTimeout(() => { el.className = "mt-2"; el.textContent = ""; }, ok ? 4000 : 8000);
    },

    render() {
        const body = document.getElementById("userAdminBody");
        body.innerHTML = "";
        this.users.forEach(u => body.appendChild(this.row(u)));
    },

    cell(text) {
        const td = document.createElement("td");
        td.textContent = text;
        return td;
    },

    row(u) {
        const tr = document.createElement("tr");
        tr.dataset.userId = u.id;
        const nameTd = this.cell(u.username);
        if (u.isSelf) {
            const you = document.createElement("span");
            you.className = "badge bg-secondary ms-1";
            you.textContent = "you";
            nameTd.appendChild(you);
        }
        tr.appendChild(nameTd);
        tr.appendChild(this.cell(u.displayName || ""));
        tr.appendChild(this.cell(u.role));
        tr.appendChild(this.cell(u.isApproved ? "Yes" : "Pending"));
        tr.appendChild(this.cell(u.isActive ? "Yes" : "No"));
        tr.appendChild(this.cell(u.lastLogin ? new Date(u.lastLogin).toLocaleString() : ""));
        const actions = document.createElement("td");
        const group = document.createElement("div");
        group.className = "d-flex flex-wrap gap-1";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "Actions for " + u.username);
        this.buttonsFor(u).forEach(b => group.appendChild(b));
        actions.appendChild(group);
        tr.appendChild(actions);
        return tr;
    },

    srb({ cls, icon, text, iconOnly = true, onClick, destructive = false }) {
        const b = document.createElement("sml-reactive-button");
        b.className = "btn btn-sm " + cls;
        b.dataset.icon = icon;
        b.dataset.text = text;
        if (iconOnly) b.dataset.iconOnly = "true";
        if (destructive) b.dataset.buttonType = "destructive";
        b.title = text;
        b.addEventListener("click", onClick);
        return b;
    },

    buttonsFor(u) {
        const who = u.username;
        const list = [];
        if (!u.isApproved) {
            list.push(this.srb({ cls: "btn-Green", icon: "bi bi-check-lg", text: "Approve", iconOnly: false, onClick: () => this.run("Approve", u, "Approved " + who + ".") }));
            if (!u.isSelf) list.push(this.srb({ cls: "btn-FireBrick", icon: "bi bi-x-lg", text: "Reject", iconOnly: false, destructive: true, onClick: () => this.reject(u) }));
        }
        if (!u.isSelf) {
            list.push(u.isActive
                ? this.srb({ cls: "btn-DarkOrange", icon: "bi bi-person-slash", text: "Deactivate This User", onClick: () => this.run("ToggleActive", u, "Deactivated " + who + ". They are signed out.") })
                : this.srb({ cls: "btn-DarkGreen", icon: "bi bi-person-check", text: "Activate This User", onClick: () => this.run("ToggleActive", u, "Activated " + who + ".") }));
            list.push(u.role === "Admin"
                ? this.srb({ cls: "btn-Indigo", icon: "bi bi-shield-minus", text: "Remove Admin Rights", onClick: () => this.toggleRole(u) })
                : this.srb({ cls: "btn-Purple", icon: "bi bi-shield-plus", text: "Make This User an Admin", onClick: () => this.toggleRole(u) }));
        }
        list.push(this.srb({ cls: "btn-SteelBlue", icon: "bi bi-key", text: u.isSelf ? "Change My Password" : "Change This User's Password", onClick: () => this.openPassword(u) }));
        list.push(this.srb({ cls: "btn-Teal", icon: "bi bi-pencil-square", text: "Edit Display Name", onClick: () => this.openDisplayName(u) }));
        if (!u.isSelf && u.isApproved) {
            list.push(this.srb({ cls: "btn-Crimson", icon: "bi bi-trash", text: "Delete This User", destructive: true, onClick: () => this.remove(u) }));
        }
        return list;
    },

    replaceUser(user) {
        const i = this.users.findIndex(x => x.id === user.id);
        if (i >= 0) this.users[i] = user;
        const old = document.querySelector('#userAdminBody tr[data-user-id="' + user.id + '"]');
        const tr = this.row(user);
        if (old) old.replaceWith(tr); else document.getElementById("userAdminBody").appendChild(tr);
        return tr;
    },

    dropUser(id) {
        this.users = this.users.filter(x => x.id !== id);
        document.querySelector('#userAdminBody tr[data-user-id="' + id + '"]')?.remove();
    },

    /// Run an action, re-draw the row, and keep keyboard focus on the same spot.
    async run(action, u, okMessage, extra) {
        const res = await api.post(action, Object.assign({ id: u.id }, extra || {}));
        if (res.error) { this.status(res.error, false); return res; }
        if (res.deleted) {
            this.dropUser(res.deleted);
            this.status(okMessage, true);
            document.getElementById("userAdminTable").focus?.();
            return res;
        }
        const tr = this.replaceUser(res.user);
        this.status(okMessage, true);
        tr.querySelector("sml-reactive-button")?.focus();
        return res;
    },

    reject(u) {
        if (!confirm("Reject the registration for " + u.username + "? Their account is removed.")) return;
        this.run("Reject", u, "Rejected " + u.username + ".");
    },

    toggleRole(u) {
        const msg = u.role === "Admin"
            ? "Remove admin rights from " + u.username + "? They are signed out and log in as a normal user."
            : "Make " + u.username + " an admin? They can manage all users. They are signed out and log in again as admin.";
        if (!confirm(msg)) return;
        this.run("ToggleRole", u, u.role === "Admin" ? u.username + " is now a normal user." : u.username + " is now an admin.");
    },

    remove(u) {
        if (!confirm("Delete " + u.username + " permanently? Their private saved music and API tokens are deleted. Music they shared stays shared under their name. This can't be undone.")) return;
        this.run("Delete", u, "Deleted " + u.username + ".");
    },

    openPassword(u) {
        this.current = u;
        document.getElementById("userPasswordName").textContent = u.username;
        document.getElementById("userPasswordNew").value = "";
        document.getElementById("userPasswordConfirm").value = "";
        document.getElementById("userPasswordError").textContent = "";
        this.passwordModal.show();
    },

    async savePassword() {
        const u = this.current;
        if (!u) return;
        const pw = document.getElementById("userPasswordNew").value;
        const confirmPw = document.getElementById("userPasswordConfirm").value;
        const err = document.getElementById("userPasswordError");
        if (pw.length < 8) { err.textContent = "Password must be at least 8 characters."; return; }
        if (pw !== confirmPw) { err.textContent = "Passwords do not match."; return; }
        const res = await api.post("SetPassword", { id: u.id, password: pw });
        if (res.error) { err.textContent = res.error; return; }
        this.passwordModal.hide();
        this.replaceUser(res.user);
        this.status(u.isSelf ? "Your password was changed." : "Password changed for " + u.username + ". They are signed out.", true);
    },

    openDisplayName(u) {
        this.current = u;
        document.getElementById("userNameUser").textContent = u.username;
        document.getElementById("userNameInput").value = u.displayName || "";
        document.getElementById("userNameError").textContent = "";
        this.nameModal.show();
    },

    async saveDisplayName() {
        const u = this.current;
        if (!u) return;
        const res = await api.post("SetDisplayName", { id: u.id, displayName: document.getElementById("userNameInput").value });
        if (res.error) { document.getElementById("userNameError").textContent = res.error; return; }
        this.nameModal.hide();
        this.replaceUser(res.user);
        this.status("Display name saved for " + u.username + ".", true);
    }
};

userAdmin.init();
