// ==========================================
// STATE & UTILS
// ==========================================
let state = {
    projects: [],
    editingId: null,
    targetProjectIdForModal: null,
    searchTimeout: null,
    currentProjectFilter: 'ALL',
    currentStatusFilter: 'ALL',
    filterFromDate: null,
    filterToDate: null
};

let authToken = localStorage.getItem('authToken');
let currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
let selectedProjects = new Set();

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

function escapeHTML(str) {
    if (!str) return '';
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };
    return str.toString().replace(/[&<>"']/g, char => map[char]);
}

function escapeJSString(str) {
    if (!str) return '';
    return str
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r');
}

function formatDate(dateStr) {
    return dateStr ? new Date(dateStr).toLocaleDateString('vi-VN') : 'N/A';
}

function isTaskOverdue(p) {
    if (!p || !p.completionDate || p.status === 'Hoàn thành') return false;
    return new Date(p.completionDate).setHours(0, 0, 0, 0) < new Date().setHours(0, 0, 0, 0);
}

function showToast(msg, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icon = type === 'success' ? 'fa-check' : 'fa-exclamation-triangle';
    toast.innerHTML = `<i class="fa-solid ${icon}"></i> ${escapeHTML(msg)}`;
    
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function toggleLoading(show) {
    document.getElementById('loadingOverlay').style.display = show ? 'flex' : 'none';
}

function getContrastColor(hexColor) {
    const r = parseInt(hexColor.substr(1, 2), 16);
    const g = parseInt(hexColor.substr(3, 2), 16);
    const b = parseInt(hexColor.substr(5, 2), 16);
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness > 128 ? '#000' : '#fff';
}

// ==========================================
// DARK MODE (1.1)
// ==========================================

function toggleDarkMode() {
    const isDarkMode = document.body.classList.toggle('dark-mode');
    localStorage.setItem('darkMode', isDarkMode);
    updateThemeIcon();
}

function updateThemeIcon() {
    const btn = document.querySelector('.theme-toggle i');
    if (document.body.classList.contains('dark-mode')) {
        btn.className = 'fa-solid fa-sun';
    } else {
        btn.className = 'fa-solid fa-moon';
    }
}

function initDarkMode() {
    const isDarkMode = localStorage.getItem('darkMode') === 'true';
    if (isDarkMode) {
        document.body.classList.add('dark-mode');
    }
    updateThemeIcon();
}

// ==========================================
// AUTH MANAGEMENT (2.1)
// ==========================================

function switchAuthTab(tab) {
    document.getElementById('loginTab').style.display = tab === 'login' ? 'block' : 'none';
    document.getElementById('registerTab').style.display = tab === 'register' ? 'block' : 'none';
}

async function handleLogin() {
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    
    if (!username || !password) {
        return showToast('Vui lòng nhập username và password', 'error');
    }
    
    toggleLoading(true);
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await res.json();
        
        if (!res.ok) {
            showToast(data.error || 'Đăng nhập thất bại', 'error');
            return;
        }
        
        authToken = data.token;
        currentUser = data.user;
        
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
        
        showToast('Đăng nhập thành công!');
        document.getElementById('loginModal').style.display = 'none';
        updateUserDisplay();
        showAdminPanelIfNeeded();
        await fetchProjects();
    } catch (e) {
        showToast('Lỗi: ' + e.message, 'error');
    } finally {
        toggleLoading(false);
    }
}

async function handleRegister() {
    const username = document.getElementById('regUsername').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    
    if (!username || !email || !password) {
        return showToast('Vui lòng điền đầy đủ thông tin', 'error');
    }
    
    if (username.length < 3) {
        return showToast('Username tối thiểu 3 ký tự', 'error');
    }
    
    if (password.length < 6) {
        return showToast('Password tối thiểu 6 ký tự', 'error');
    }
    
    toggleLoading(true);
    try {
        const res = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });
        
        const data = await res.json();
        
        if (!res.ok) {
            showToast(data.error || 'Đăng ký thất bại', 'error');
            return;
        }
        
        authToken = data.token;
        currentUser = data.user;
        
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
        
        showToast('Đăng ký thành công!');
        document.getElementById('loginModal').style.display = 'none';
        updateUserDisplay();
        showAdminPanelIfNeeded();
        await fetchProjects();
    } catch (e) {
        showToast('Lỗi: ' + e.message, 'error');
    } finally {
        toggleLoading(false);
    }
}

function handleLogout() {
    if (confirm('Bạn có chắc muốn đăng xuất?')) {
        localStorage.removeItem('authToken');
        localStorage.removeItem('currentUser');
        localStorage.removeItem('projects_backup');
        
        authToken = null;
        currentUser = {};
        selectedProjects.clear();
        
        document.getElementById('loginModal').style.display = 'flex';
        showToast('Đã đăng xuất');
    }
}

function updateUserDisplay() {
    if (currentUser && currentUser.username) {
        document.getElementById('currentUsername').textContent = currentUser.username;
        document.getElementById('userAvatar').textContent = currentUser.username.charAt(0).toUpperCase();
    }
}

function showAdminPanelIfNeeded() {
    if (currentUser.role === 'admin') {
        document.getElementById('adminNavBtn').style.display = 'block';
    } else {
        document.getElementById('adminNavBtn').style.display = 'none';
    }
}

function checkAuth() {
    if (!authToken || !currentUser.id) {
        document.getElementById('loginModal').style.display = 'flex';
        return false;
    }
    return true;
}

// ==========================================
// API CALLS
// ==========================================

async function apiCall(url, method = 'GET', body = null) {
    toggleLoading(true);
    try {
        const options = {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${authToken}`
            }
        };
        if (body) options.body = JSON.stringify(body);
        
        const res = await fetch(url, options);
        const data = await res.json();
        
        if (res.status === 401) {
            localStorage.removeItem('authToken');
            authToken = null;
            document.getElementById('loginModal').style.display = 'flex';
            throw new Error('Phiên đăng nhập hết hạn');
        }
        
        if (!res.ok) {
            throw new Error(data.error || `Lỗi (${res.status})`);
        }
        return data;
    } catch (e) {
        showToast(e.message, 'error');
        throw e;
    } finally {
        toggleLoading(false);
    }
}

async function fetchProjects() {
    try {
        state.projects = await apiCall('/api/projects');
        localStorage.setItem('projects_backup', JSON.stringify(state.projects));
        document.getElementById('backupStatus').innerHTML = '<i class="fa-solid fa-cloud"></i> Đã đồng bộ';
    } catch (err) {
        const backup = localStorage.getItem('projects_backup');
        if (backup) {
            try {
                state.projects = JSON.parse(backup);
                document.getElementById('backupStatus').innerHTML = '<i class="fa-solid fa-cloud-arrow-down"></i> Offline';
            } catch (e) {
                state.projects = [];
            }
        } else {
            state.projects = [];
        }
    }
    
    renderSidebarProjects();
    renderDashboard();
    renderKanban();
    renderProjectsList();
    renderTimeline();
    updateDataLists();
}

// ==========================================
// TAB NAVIGATION
// ==========================================

function switchTab(tabId, menuElement) {
    if (menuElement) {
        document.querySelectorAll('.nav-btn').forEach(el => el.classList.remove('active'));
        menuElement.classList.add('active');
    }
    document.querySelectorAll('.section').forEach(sec => sec.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
}

function setProjectFilter(pName, element) {
    state.currentProjectFilter = pName;
    document.querySelectorAll('#projectNavList .menu-item').forEach(el => el.classList.remove('active'));
    element.classList.add('active');
    document.getElementById('dashTitle').innerText = pName === 'ALL' ? 'Tất cả dự án' : escapeHTML(pName);
    switchTab('tab-dashboard', document.querySelectorAll('.nav-btn')[0]);
    renderDashboard();
}

function setQuickFilter(status, element) {
    state.currentStatusFilter = status;
    document.querySelectorAll('#statusNavList .menu-item').forEach(el => el.classList.remove('active'));
    element.classList.add('active');
    switchTab('tab-dashboard', document.querySelectorAll('.nav-btn')[0]);
    renderDashboard();
}

function renderSidebarProjects() {
    const uniqueProjects = [...new Set(state.projects.map(p => p.name).filter(Boolean))];
    let html = `<div class="menu-item ${state.currentProjectFilter === 'ALL' ? 'active' : ''}" onclick="setProjectFilter('ALL', this)">
                    <div style="width:8px; height:8px; border-radius:50%; background:#9ca3af; margin-right:8px"></div> Tất cả
                </div>`;
    
    uniqueProjects.forEach(name => {
        const isActive = state.currentProjectFilter === name ? 'active' : '';
        const escapedName = escapeJSString(name);
        html += `<div class="menu-item ${isActive}" onclick="setProjectFilter('${escapedName}', this)">
                    <div style="width:8px; height:8px; border-radius:50%; background:var(--primary); margin-right:8px"></div> ${escapeHTML(name)}
                 </div>`;
    });
    
    document.getElementById('projectNavList').innerHTML = html;
}

// ==========================================
// DATE FILTER (1.2)
// ==========================================

function applyDateFilter() {
    state.filterFromDate = document.getElementById('filterFromDate').value;
    state.filterToDate = document.getElementById('filterToDate').value;
    renderDashboard();
}

function resetDateFilter() {
    document.getElementById('filterFromDate').value = '';
    document.getElementById('filterToDate').value = '';
    state.filterFromDate = null;
    state.filterToDate = null;
    renderDashboard();
}

function isDateInRange(dateStr) {
    if (!dateStr) return true;
    
    const date = new Date(dateStr).getTime();
    
    if (state.filterFromDate) {
        const fromDate = new Date(state.filterFromDate).getTime();
        if (date < fromDate) return false;
    }
    
    if (state.filterToDate) {
        const toDate = new Date(state.filterToDate).getTime();
        if (date > toDate) return false;
    }
    
    return true;
}

// ==========================================
// DASHBOARD (1.3 - CHARTS)
// ==========================================

function renderDashboard() {
    let filtered = state.projects;
    if (state.currentProjectFilter !== 'ALL') {
        filtered = filtered.filter(p => p.name === state.currentProjectFilter);
    }
    if (state.currentStatusFilter === 'OVERDUE') {
        filtered = filtered.filter(p => isTaskOverdue(p));
    } else if (state.currentStatusFilter !== 'ALL') {
        filtered = filtered.filter(p => p.status === state.currentStatusFilter);
    }
    filtered = filtered.filter(p => isDateInRange(p.completionDate));

    let total = filtered.length;
    let done = filtered.filter(p => p.status === 'Hoàn thành').length;
    let testing = filtered.filter(p => p.status === 'Đang Test').length;
    let overdue = filtered.filter(p => isTaskOverdue(p)).length;

    let picMap = {};
    filtered.filter(p => p.status !== 'Hoàn thành').forEach(p => {
        const pic = p.assignee || 'Trống';
        picMap[pic] = (picMap[pic] || 0) + 1;
    });
    const maxPicTasks = Math.max(...Object.values(picMap), 1);

    const container = document.getElementById('dashboardContainer');
    let html = `
        <div class="stats-grid">
            <div class="stat-card"><div class="number" style="color: var(--primary)">${total}</div><div class="label">Tổng task</div></div>
            <div class="stat-card"><div class="number" style="color: var(--success)">${done}</div><div class="label">Hoàn thành</div></div>
            <div class="stat-card"><div class="number" style="color: var(--warning)">${testing}</div><div class="label">Đang làm</div></div>
            <div class="stat-card"><div class="number" style="color: var(--danger)">${overdue}</div><div class="label">Trễ hạn</div></div>
        </div>`;

    const progressPercent = total === 0 ? 0 : Math.round((done / total) * 100);
    
    const statusChartId = `statusChart_${Date.now()}`;
    html += `
        <div class="mid-grid">
            <div class="widget">
                <div class="widget-title"><i class="fa-solid fa-chart-line"></i> Tiến độ</div>
                <div class="progress-container">
                    <div class="progress-header"><span>Hoàn thành</span><span>${done}/${total} · ${progressPercent}%</span></div>
                    <div class="progress-bg"><div class="progress-fill" style="width: ${progressPercent}%"></div></div>
                </div>
            </div>
            
            <div class="widget">
                <div class="widget-title"><i class="fa-solid fa-chart-pie"></i> Phân bố trạng thái</div>
                <canvas id="${statusChartId}" style="max-height: 200px;"></canvas>
            </div>
        </div>`;

    const picChartId = `picChart_${Date.now()}`;
    html += `
        <div class="widget">
            <div class="widget-title"><i class="fa-solid fa-users"></i> Khối lượng PIC</div>
            <canvas id="${picChartId}" style="max-height: 200px;"></canvas>
        </div>`;

    const recentTasks = [...filtered].sort((a, b) => b.id - a.id).slice(0, 8);
    html += `
        <div class="widget">
            <div class="widget-title"><i class="fa-solid fa-clock-rotate-left"></i> Task gần đây</div>
            <div class="recent-list">
                ${recentTasks.map(p => {
                    const isLate = isTaskOverdue(p);
                    const initial = (p.name || '?').charAt(0).toUpperCase();
                    const bgColor = p.assigneeColor || 'var(--primary-light)';
                    const textColor = getContrastColor(p.assigneeColor || '#e0e7ff');
                    return `
                    <div class="recent-item" onclick="editProject('${escapeJSString(p.id)}')">
                        <div class="avatar" style="background: ${isLate ? '#fee2e2' : bgColor}; color: ${isLate ? 'var(--danger)' : textColor}">${escapeHTML(initial)}</div>
                        <div class="r-info">
                            <div class="r-title">${escapeHTML(p.testName)}</div>
                            <div class="r-sub">${escapeHTML(p.assignee || 'Trống')} · ${escapeHTML(p.status)}</div>
                        </div>
                    </div>`;
                }).join('') || '<div style="font-size:12px; color:var(--text-muted)">Không có</div>'}
            </div>
        </div>`;
    
    container.innerHTML = html;

    setTimeout(() => {
        renderStatusChart(statusChartId, filtered);
        renderPicChart(picChartId, picMap);
    }, 100);
}

function renderStatusChart(canvasId, filtered) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const khoidao = filtered.filter(p => p.status === 'Khởi tạo').length;
    const dangtao = filtered.filter(p => p.status === 'Đang Test').length;
    const hoanthanh = filtered.filter(p => p.status === 'Hoàn thành').length;
    const ng = filtered.filter(p => p.status === 'NG (Lỗi)').length;

    new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: ['Khởi tạo', 'Đang Test', 'Hoàn thành', 'NG'],
            datasets: [{
                data: [khoidao, dangtao, hoanthanh, ng],
                backgroundColor: ['#9ca3af', '#3b82f6', '#10b981', '#ef4444'],
                borderColor: 'var(--bg-surface)',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { font: { size: 12 }, color: 'var(--text-main)' }
                }
            }
        }
    });
}

function renderPicChart(canvasId, picMap) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const topPics = Object.entries(picMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const labels = topPics.map(([name]) => name);
    const data = topPics.map(([, count]) => count);

    new Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Số job',
                data: data,
                backgroundColor: '#6366f1',
                borderColor: '#4f46e5',
                borderWidth: 1,
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    ticks: { color: 'var(--text-muted)' },
                    grid: { color: 'var(--border)' }
                },
                y: {
                    ticks: { color: 'var(--text-muted)' }
                }
            }
        }
    });
}

// ==========================================
// KANBAN
// ==========================================

function renderKanban() {
    const board = document.getElementById('kanbanBoard');
    const activeProjects = state.projects.filter(
        p => p.status !== 'Hoàn thành' && p.status !== 'NG (Lỗi)' && p.chamber
    );

    if (activeProjects.length === 0) {
        board.innerHTML = `<div style="padding:40px; text-align:center; color:var(--text-muted)">Không có Chamber đang chạy</div>`;
        return;
    }

    const chamberGroups = {};
    activeProjects.forEach(p => {
        if (!chamberGroups[p.chamber]) {
            chamberGroups[p.chamber] = { list: [], totalQty: 0 };
        }
        chamberGroups[p.chamber].list.push(p);
        chamberGroups[p.chamber].totalQty += (p.items || []).reduce((sum, item) => sum + (item.qty || 0), 0);
    });

    let html = '<div class="kanban-wrapper">';
    for (const [chamber, data] of Object.entries(chamberGroups)) {
        html += `
         <div class="kanban-column">
            <div class="kanban-header">
                <div>
                    <div class="kanban-header-title"><i class="fa-solid fa-temperature-arrow-up"></i> ${escapeHTML(chamber)}</div>
                    <div style="font-size: 11px; color: var(--text-muted);">Chứa: ${data.totalQty} pcs</div>
                </div>
                <span class="badge">${data.list.length}</span>
            </div>
            <div class="kanban-body">
               ${data.list.map(p => {
                   const qty = (p.items || []).reduce((sum, item) => sum + (item.qty || 0), 0);
                   const overdue = isTaskOverdue(p);
                   return `
                   <div class="kanban-card ${overdue ? 'overdue' : ''}" onclick="editProject('${escapeJSString(p.id)}')">
                       <div class="k-title">${escapeHTML(p.name)} - ${escapeHTML(p.testName)}</div>
                       <div class="k-items">Hàng: ${(p.items || []).map(i => `${escapeHTML(i.name)}(${i.qty})`).join(', ')}</div>
                       <div class="k-footer">
                           <span><i class="fa-solid fa-user"></i> ${escapeHTML(p.assignee || 'Trống')}</span>
                           <span style="font-weight:600; color:${overdue?'var(--danger)':'var(--text-muted)'}">${overdue?'Quá hạn':qty+' pcs'}</span>
                       </div>
                   </div>`;
               }).join('')}
            </div>
         </div>`;
    }
    board.innerHTML = html + '</div>';
}

// ==========================================
// LIST & SEARCH
// ==========================================

function renderProjectsList() {
    const list = document.getElementById('projectList');
    const query = (document.getElementById('searchInput').value || '').toLowerCase();
    
    const filtered = state.projects.filter(p => {
        const text = `${p.name} ${p.testName} ${p.chamber} ${p.assignee}`.toLowerCase();
        return text.includes(query);
    });

    list.innerHTML = filtered.map(p => {
        let statusClass = 'status-init';
        if (p.status === 'Đang Test') statusClass = 'status-testing';
        if (p.status === 'Hoàn thành') statusClass = 'status-done';
        if (p.status === 'NG (Lỗi)') statusClass = 'status-ng';

        const isSelected = selectedProjects.has(p.id);

        return `
        <div class="project-card" style="border: ${isSelected ? '2px solid var(--primary)' : '1px solid var(--border)'}; background: ${isSelected ? 'var(--primary-light)' : 'white'}; position: relative;">
            <input type="checkbox" onchange="toggleProjectSelection('${escapeJSString(p.id)}')" ${isSelected ? 'checked' : ''} style="width: 20px; height: 20px; cursor: pointer; position: absolute; top: 16px; right: 16px;">
            
            <div style="display:flex; justify-content:space-between; padding-right: 30px;">
                <div>
                    <h3 style="font-size:15px; margin-bottom:4px">${escapeHTML(p.name)}</h3>
                    <span class="status-badge ${statusClass}">${escapeHTML(p.status)}</span>
                </div>
                <div style="display: flex; gap: 6px;">
                    <button class="btn" style="padding:4px 8px; background: #fffbeb; border: 1px solid #fde68a;" onclick="openModal('${escapeJSString(p.id)}')" title="Ghép"><i class="fa-solid fa-box-open"></i></button>
                    <button class="btn" style="padding:4px 8px; background: #f3f4f6; border: 1px solid var(--border);" onclick="editProject('${escapeJSString(p.id)}')" title="Sửa"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn" style="padding:4px 8px; background: #f3f4f6; border: 1px solid var(--border);" onclick="deleteProject('${escapeJSString(p.id)}')" title="Xóa"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            <div style="font-size:12px; color:var(--text-muted); display:flex; flex-direction:column; gap:4px; margin-top: 8px;">
                <div><i class="fa-solid fa-vial"></i> ${escapeHTML(p.testName)}</div>
                <div><i class="fa-solid fa-temperature-arrow-up"></i> ${escapeHTML(p.chamber || 'N/A')}</div>
                <div><i class="fa-solid fa-user"></i> ${escapeHTML(p.assignee || 'N/A')}</div>
            </div>
        </div>`;
    }).join('');
}

document.addEventListener('DOMContentLoaded', () => {
    const input = document.getElementById('searchInput');
    if (input) {
        input.addEventListener('input', () => {
            clearTimeout(state.searchTimeout);
            state.searchTimeout = setTimeout(renderProjectsList, 300);
        });
    }
});

// ==========================================
// TIMELINE (2.2)
// ==========================================

function renderTimeline() {
    const container = document.getElementById('timelineContainer');
    const fromDate = document.getElementById('timelineFromDate').value;
    const toDate = document.getElementById('timelineToDate').value;
    
    const activities = [];
    
    state.projects.forEach(project => {
        if (project.createdAt) {
            activities.push({
                id: project.id + '_created',
                type: 'create',
                title: `Tạo: ${project.name}`,
                description: `Bài test: ${project.testName}`,
                user: project.createdBy || 'System',
                timestamp: new Date(project.createdAt),
                icon: 'fa-plus-circle',
                color: '#10b981'
            });
        }
        
        if (project.updatedAt && project.updatedAt !== project.createdAt) {
            activities.push({
                id: project.id + '_updated',
                type: 'update',
                title: `Cập nhật: ${project.name}`,
                description: `Trạng thái: ${project.status}`,
                user: project.updatedBy || 'System',
                timestamp: new Date(project.updatedAt),
                icon: 'fa-pen',
                color: '#3b82f6'
            });
        }
        
        if (project.tasks && Array.isArray(project.tasks)) {
            project.tasks.forEach((task, idx) => {
                activities.push({
                    id: project.id + '_task_' + idx,
                    type: 'task',
                    title: task.text,
                    description: `${project.name}`,
                    user: task.createdBy || 'System',
                    timestamp: new Date(task.createdAt),
                    icon: 'fa-note-sticky',
                    color: '#f59e0b'
                });
            });
        }
    });
    
    let filtered = activities;
    if (fromDate) {
        const from = new Date(fromDate).getTime();
        filtered = filtered.filter(a => a.timestamp.getTime() >= from);
    }
    if (toDate) {
        const to = new Date(toDate).getTime() + 86400000;
        filtered = filtered.filter(a => a.timestamp.getTime() <= to);
    }
    
    filtered.sort((a, b) => b.timestamp - a.timestamp);
    
    if (filtered.length === 0) {
        container.innerHTML = '<div style="padding: 40px; text-align: center; color: var(--text-muted)">Không có hoạt động</div>';
        return;
    }
    
    let html = '<div class="timeline">';
    filtered.forEach((activity) => {
        const date = activity.timestamp.toLocaleDateString('vi-VN');
        const time = activity.timestamp.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        
        html += `
        <div class="timeline-item">
            <div class="timeline-marker" style="background: ${activity.color};">
                <i class="fa-solid ${activity.icon}"></i>
            </div>
            <div class="timeline-content">
                <div class="timeline-title">${escapeHTML(activity.title)}</div>
                <div class="timeline-description">${escapeHTML(activity.description)}</div>
                <div class="timeline-meta">
                    <span><i class="fa-solid fa-user"></i> ${escapeHTML(activity.user)}</span>
                    <span><i class="fa-solid fa-calendar"></i> ${date}</span>
                    <span><i class="fa-solid fa-clock"></i> ${time}</span>
                </div>
            </div>
        </div>`;
    });
    html += '</div>';
    
    container.innerHTML = html;
}

// ==========================================
// FORM FUNCTIONS
// ==========================================

function updateDataLists() {
    const getUniques = (key) => [...new Set(state.projects.map(p => p[key]).filter(Boolean))];
    
    document.getElementById('projectNames').innerHTML = getUniques('name').map(n => `<option value="${escapeHTML(n)}">`).join('');
    document.getElementById('testNames').innerHTML = getUniques('testName').map(n => `<option value="${escapeHTML(n)}">`).join('');
    document.getElementById('picNames').innerHTML = getUniques('assignee').map(n => `<option value="${escapeHTML(n)}">`).join('');
    document.getElementById('chamberNames').innerHTML = getUniques('chamber').map(n => `<option value="${escapeHTML(n)}">`).join('');
}

function updateAvatarPreview() {
    const name = (document.getElementById('pAssignee').value || '?').charAt(0).toUpperCase();
    const color = document.getElementById('pAssigneeColor').value;
    const preview = document.getElementById('avatarPreview');
    
    if (preview) {
        preview.textContent = name;
        preview.style.background = color;
        preview.style.color = getContrastColor(color);
    }
}

async function saveProject() {
    const name = document.getElementById('pName').value.trim();
    const testName = document.getElementById('pTestName').value.trim();
    const assignee = document.getElementById('pAssignee').value.trim();
    const assigneeColor = document.getElementById('pAssigneeColor').value;
    const status = document.getElementById('pStatus').value;
    const receiveDate = document.getElementById('pReceiveDate').value;
    const startTestDate = document.getElementById('pStartTestDate').value;
    const completionDate = document.getElementById('pCompletionDate').value;
    const chamber = document.getElementById('pChamber').value.trim();
    const notes = document.getElementById('pNotes').value.trim();
    const initialItem = document.getElementById('pInitialItem').value.trim() || 'Hàng mẫu';
    const initialQty = parseInt(document.getElementById('pInitialQty').value) || 1;

    if (!name) return showToast("Thiếu Tên dự án!", "error");
    if (!testName) return showToast("Thiếu Tên bài test!", "error");

    const data = {
        name,
        testName,
        assignee,
        assigneeColor,
        status,
        receiveDate,
        startTestDate,
        completionDate,
        chamber,
        notes,
        items: [{ name: initialItem, qty: initialQty }]
    };

    try {
        if (state.editingId) {
            const oldP = state.projects.find(x => x.id === state.editingId);
            data.items = oldP.items || [];
            await apiCall(`/api/projects/${state.editingId}`, 'PUT', data);
            showToast("Cập nhật thành công!");
        } else {
            await apiCall('/api/projects', 'POST', data);
            showToast("Tạo thành công!");
        }
        resetForm();
        await fetchProjects();
        switchTab('tab-list', document.querySelectorAll('.nav-btn')[2]);
    } catch (e) {
        // Error shown by apiCall
    }
}

function editProject(id) {
    const p = state.projects.find(x => x.id === id);
    if (!p) return;

    state.editingId = id;
    document.getElementById('pName').value = p.name || '';
    document.getElementById('pTestName').value = p.testName || '';
    document.getElementById('pAssignee').value = p.assignee || '';
    document.getElementById('pAssigneeColor').value = p.assigneeColor || '#6366f1';
    document.getElementById('pStatus').value = p.status || 'Khởi tạo';
    document.getElementById('pReceiveDate').value = p.receiveDate || '';
    document.getElementById('pStartTestDate').value = p.startTestDate || '';
    document.getElementById('pCompletionDate').value = p.completionDate || '';
    document.getElementById('pChamber').value = p.chamber || '';
    document.getElementById('pNotes').value = p.notes || '';

    if (p.items && p.items.length) {
        document.getElementById('pInitialItem').value = p.items[0].name;
        document.getElementById('pInitialQty').value = p.items[0].qty;
    }

    updateAvatarPreview();
    renderComments(id);
    document.getElementById('formTitle').innerHTML = '<i class="fa-solid fa-pen"></i> Sửa dự án';
    document.getElementById('btnCancelEdit').style.display = 'block';
    switchTab('tab-form', document.querySelectorAll('.nav-btn')[4]);
}

async function deleteProject(id) {
    if (!confirm("Xác nhận xóa?")) return;
    try {
        await apiCall(`/api/projects/${id}`, 'DELETE');
        showToast("Đã xóa!");
        await fetchProjects();
    } catch (e) {
        // Error shown
    }
}

function resetForm() {
    document.querySelectorAll('#formCard input, #formCard select, #formCard textarea').forEach(el => {
        if (el.type === 'number') el.value = '1';
        else if (el.type !== 'date') el.value = '';
    });
    document.getElementById('pStatus').value = 'Khởi tạo';
    document.getElementById('pCommentsList').innerHTML = '';
    document.getElementById('pCommentInput').value = '';
    state.editingId = null;
    document.getElementById('btnCancelEdit').style.display = 'none';
    document.getElementById('formTitle').innerHTML = '<i class="fa-solid fa-plus-circle"></i> Tạo phiếu Test';
}

function exportExcel() {
    if (state.projects.length === 0) {
        return showToast('Không có dữ liệu!', 'error');
    }

    const data = state.projects.map(p => ({
        "Dự án": p.name,
        "Bài Test": p.testName,
        "PIC": p.assignee,
        "Trạng thái": p.status,
        "Chamber": p.chamber,
        "Ngày bắt đầu": formatDate(p.startTestDate),
        "Ngày dự kiến": formatDate(p.completionDate),
        "Tạo bởi": p.createdBy
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Lab_Data");
    XLSX.writeFile(wb, `Lab_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
}

// ==========================================
// COMMENTS (2.3)
// ==========================================

async function addComment() {
    const projectId = state.editingId;
    if (!projectId) {
        return showToast('Chọn dự án trước', 'error');
    }
    
    const commentText = document.getElementById('pCommentInput').value.trim();
    if (!commentText) {
        return showToast('Nhập bình luận', 'error');
    }
    
    try {
        await apiCall(`/api/projects/${projectId}/comments`, 'POST', { text: commentText });
        document.getElementById('pCommentInput').value = '';
        await fetchProjects();
        renderComments(projectId);
        showToast('Thêm bình luận thành công!');
    } catch (e) {
        // Error shown
    }
}

function renderComments(projectId) {
    const project = state.projects.find(p => p.id === projectId);
    if (!project) return;
    
    const container = document.getElementById('pCommentsList');
    const comments = project.comments || [];
    
    if (comments.length === 0) {
        container.innerHTML = '';
        return;
    }
    
    let html = '<div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px;">';
    comments.forEach(comment => {
        const date = new Date(comment.createdAt).toLocaleString('vi-VN');
        html += `
        <div style="background: var(--bg-main); padding: 8px 12px; border-radius: 6px; border-left: 3px solid var(--primary);">
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
                <span style="font-weight: 600; color: var(--primary);">${escapeHTML(comment.author)}</span>
                <span style="color: var(--text-light);">${date}</span>
            </div>
            <div style="font-size: 13px; color: var(--text-main);">${escapeHTML(comment.text)}</div>
        </div>`;
    });
    html += '</div>';
    
    container.innerHTML = html;
}

// ==========================================
// BATCH OPERATIONS (2.5)
// ==========================================

function toggleProjectSelection(projectId) {
    if (selectedProjects.has(projectId)) {
        selectedProjects.delete(projectId);
    } else {
        selectedProjects.add(projectId);
    }
    updateBatchUI();
    renderProjectsList();
}

function updateBatchUI() {
    const batchActions = document.getElementById('batchActions');
    if (selectedProjects.size > 0) {
        batchActions.style.display = 'flex';
        document.getElementById('selectedCount').textContent = selectedProjects.size;
    } else {
        batchActions.style.display = 'none';
    }
}

function clearBatchSelection() {
    selectedProjects.clear();
    updateBatchUI();
    renderProjectsList();
}

async function applyBatchStatus() {
    const newStatus = document.getElementById('batchStatus').value;
    if (!newStatus) {
        return showToast('Chọn trạng thái', 'error');
    }
    
    if (!confirm(`Cập nhật ${selectedProjects.size} project?`)) {
        return;
    }
    
    try {
        for (const projectId of selectedProjects) {
            const project = state.projects.find(p => p.id === projectId);
            if (project) {
                await apiCall(`/api/projects/${projectId}`, 'PUT', {
                    ...project,
                    status: newStatus
                });
            }
        }
        showToast(`Cập nhật ${selectedProjects.size} project thành công`);
        selectedProjects.clear();
        updateBatchUI();
        await fetchProjects();
    } catch (e) {
        // Error shown
    }
}

async function applyBatchAssignee() {
    const newAssignee = document.getElementById('batchAssignee').value.trim();
    if (!newAssignee) {
        return showToast('Nhập tên PIC', 'error');
    }
    
    if (!confirm(`Gán ${newAssignee} cho ${selectedProjects.size} project?`)) {
        return;
    }
    
    try {
        for (const projectId of selectedProjects) {
            const project = state.projects.find(p => p.id === projectId);
            if (project) {
                await apiCall(`/api/projects/${projectId}`, 'PUT', {
                    ...project,
                    assignee: newAssignee
                });
            }
        }
        showToast(`Gán ${newAssignee} thành công`);
        selectedProjects.clear();
        updateBatchUI();
        await fetchProjects();
    } catch (e) {
        // Error shown
    }
}

async function deleteBatchProjects() {
    if (!confirm(`Xóa ${selectedProjects.size} project?`)) {
        return;
    }
    
    try {
        for (const projectId of selectedProjects) {
            await apiCall(`/api/projects/${projectId}`, 'DELETE');
        }
        showToast(`Xóa ${selectedProjects.size} project`);
        selectedProjects.clear();
        updateBatchUI();
        await fetchProjects();
    } catch (e) {
        // Error shown
    }
}

// ==========================================
// MODAL GHÉP HÀNG
// ==========================================

function openModal(pId) {
    const p = state.projects.find(x => x.id === pId);
    if (!p) return;

    state.targetProjectIdForModal = pId;
    document.getElementById('modalChamberInfo').textContent = `Chamber: ${p.chamber || 'N/A'}`;
    document.getElementById('modalItemName').value = '';
    document.getElementById('modalItemQty').value = '1';
    document.getElementById('modalPicName').value = '';
    document.getElementById('appendModal').style.display = 'flex';
    document.getElementById('modalItemName').focus();
}

function closeModal() {
    document.getElementById('appendModal').style.display = 'none';
    state.targetProjectIdForModal = null;
}

async function confirmAppend() {
    if (!state.targetProjectIdForModal) return;

    const pId = state.targetProjectIdForModal;
    const p = state.projects.find(x => x.id === pId);
    if (!p) return closeModal();

    const newItems = document.getElementById('modalItemName').value.trim();
    const newQtyStr = document.getElementById('modalItemQty').value;
    const picName = document.getElementById('modalPicName').value.trim();

    if (!newItems) return showToast("Nhập Tên hàng!", "error");
    const newQty = parseInt(newQtyStr);
    if (isNaN(newQty) || newQty <= 0) return showToast("Số lượng không hợp lệ!", "error");
    if (!picName) return showToast("Nhập tên PIC!", "error");

    const updatedItems = [...(p.items || [])];
    const existingItem = updatedItems.find(i => i.name === newItems);
    if (existingItem) {
        existingItem.qty += newQty;
    } else {
        updatedItems.push({ name: newItems, qty: newQty });
    }

    try {
        await apiCall(`/api/projects/${pId}`, 'PUT', { ...p, items: updatedItems });
        await apiCall(`/api/projects/${pId}/tasks`, 'POST', {
            task: `[GHÉP] ${picName} thêm ${newQty} pcs "${newItems}"`
        });
        closeModal();
        await fetchProjects();
        showToast(`Ghép ${newQty} pcs thành công!`);
    } catch (e) {
        // Error shown
    }
}

window.onclick = function (event) {
    if (event.target === document.getElementById('appendModal')) {
        closeModal();
    }
};

// ==========================================
// BACKUP & RESTORE (3.4)
// ==========================================

async function createBackup() {
    if (!confirm('Tạo backup?')) return;
    
    try {
        const res = await apiCall('/api/backup', 'POST');
        showToast('Backup: ' + res.fileName);
        loadBackupList();
    } catch (e) {
        // Error shown
    }
}

async function loadBackupList() {
    try {
        const backups = await apiCall('/api/backups');
        const list = document.getElementById('backupList');
        
        if (backups.length === 0) {
            list.innerHTML = '<div style="color: var(--text-muted)">Chưa có backup</div>';
            return;
        }
        
        list.innerHTML = backups.map(backup => `
        <div style="background: var(--bg-main); padding: 12px; border-radius: 6px; border: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <div>
                <div style="font-weight: 600; color: var(--text-main);">${backup.fileName}</div>
                <div style="font-size: 12px; color: var(--text-muted);">
                    ${new Date(backup.createdAt).toLocaleString('vi-VN')} • ${backup.size}
                </div>
            </div>
            <div style="display: flex; gap: 8px;">
                <button class="btn btn-secondary" onclick="downloadBackup('${backup.fileName}')"><i class="fa-solid fa-download"></i></button>
                <button class="btn btn-secondary" onclick="restoreBackup('${backup.fileName}')"><i class="fa-solid fa-redo"></i></button>
            </div>
        </div>`).join('');
    } catch (e) {
        // Error shown
    }
}

function downloadBackup(fileName) {
    window.location.href = `/api/download-backup/${fileName}`;
}

async function restoreBackup(fileName) {
    if (!confirm('Restore sẽ thay thế dữ liệu. Chắc chắn?')) return;
    
    try {
        await apiCall('/api/restore', 'POST', { fileName });
        showToast('Restore thành công!');
        await fetchProjects();
        loadBackupList();
    } catch (e) {
        // Error shown
    }
}

// ==========================================
// EXPORT FUNCTIONS
// ==========================================

window.switchTab = switchTab;
window.setProjectFilter = setProjectFilter;
window.setQuickFilter = setQuickFilter;
window.saveProject = saveProject;
window.editProject = editProject;
window.deleteProject = deleteProject;
window.resetForm = resetForm;
window.exportExcel = exportExcel;
window.openModal = openModal;
window.closeModal = closeModal;
window.confirmAppend = confirmAppend;
window.handleLogin = handleLogin;
window.handleRegister = handleRegister;
window.handleLogout = handleLogout;
window.switchAuthTab = switchAuthTab;
window.toggleDarkMode = toggleDarkMode;
window.applyDateFilter = applyDateFilter;
window.resetDateFilter = resetDateFilter;
window.renderTimeline = renderTimeline;
window.addComment = addComment;
window.toggleProjectSelection = toggleProjectSelection;
window.clearBatchSelection = clearBatchSelection;
window.applyBatchStatus = applyBatchStatus;
window.applyBatchAssignee = applyBatchAssignee;
window.deleteBatchProjects = deleteBatchProjects;
window.createBackup = createBackup;
window.loadBackupList = loadBackupList;
window.downloadBackup = downloadBackup;
window.restoreBackup = restoreBackup;

// ==========================================
// INITIALIZATION
// ==========================================

document.addEventListener('DOMContentLoaded', () => {
    const colorInput = document.getElementById('pAssigneeColor');
    const assigneeInput = document.getElementById('pAssignee');
    
    if (colorInput) colorInput.addEventListener('change', updateAvatarPreview);
    if (assigneeInput) assigneeInput.addEventListener('input', updateAvatarPreview);
    
    if (!checkAuth()) return;
    initDarkMode();
    updateUserDisplay();
    showAdminPanelIfNeeded();
    fetchProjects();
    loadBackupList();
});