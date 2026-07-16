const express = require('express');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const app = express();
const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// ==========================================
// MIDDLEWARE
// ==========================================
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(cors({
    origin: NODE_ENV === 'production' ? process.env.ALLOWED_ORIGIN : '*',
    credentials: true
}));

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: 'Quá nhiều request từ IP này, vui lòng thử lại sau 15 phút',
    standardHeaders: true,
    legacyHeaders: false,
});
app.use('/api/', limiter);

// ==========================================
// DATABASE SETUP
// ==========================================
const DB_PATH = path.join(__dirname, 'lab-manager.db');
const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');

function initializeDatabase() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT DEFAULT 'user',
            createdAt TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            testName TEXT NOT NULL,
            assignee TEXT,
            assigneeColor TEXT DEFAULT '#6366f1',
            status TEXT DEFAULT 'Khởi tạo',
            receiveDate TEXT,
            startTestDate TEXT,
            completionDate TEXT,
            chamber TEXT,
            notes TEXT,
            createdBy TEXT NOT NULL,
            updatedBy TEXT NOT NULL,
            createdAt TEXT NOT NULL,
            updatedAt TEXT NOT NULL,
            FOREIGN KEY (createdBy) REFERENCES users(username)
        );

        CREATE TABLE IF NOT EXISTS items (
            id TEXT PRIMARY KEY,
            projectId TEXT NOT NULL,
            name TEXT NOT NULL,
            qty INTEGER NOT NULL,
            FOREIGN KEY (projectId) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            projectId TEXT NOT NULL,
            text TEXT NOT NULL,
            createdBy TEXT,
            createdAt TEXT NOT NULL,
            FOREIGN KEY (projectId) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS comments (
            id TEXT PRIMARY KEY,
            projectId TEXT NOT NULL,
            text TEXT NOT NULL,
            author TEXT NOT NULL,
            createdAt TEXT NOT NULL,
            FOREIGN KEY (projectId) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
        CREATE INDEX IF NOT EXISTS idx_projects_chamber ON projects(chamber);
        CREATE INDEX IF NOT EXISTS idx_projects_assignee ON projects(assignee);
        CREATE INDEX IF NOT EXISTS idx_projects_createdAt ON projects(createdAt);
        CREATE INDEX IF NOT EXISTS idx_items_projectId ON items(projectId);
        CREATE INDEX IF NOT EXISTS idx_tasks_projectId ON tasks(projectId);
        CREATE INDEX IF NOT EXISTS idx_comments_projectId ON comments(projectId);
    `);
    
    console.log('✅ Database initialized');
}

initializeDatabase();

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function sanitizeString(str) {
    if (typeof str !== 'string') return '';
    return str.trim().slice(0, 255);
}

function validateProjectInput(data) {
    const errors = [];

    if (!data.name || typeof data.name !== 'string') {
        errors.push('Tên dự án không hợp lệ');
    } else if (data.name.trim().length === 0) {
        errors.push('Tên dự án không được để trống');
    } else if (data.name.length > 255) {
        errors.push('Tên dự án quá dài (tối đa 255 ký tự)');
    }

    if (!data.testName || typeof data.testName !== 'string') {
        errors.push('Tên bài test không hợp lệ');
    } else if (data.testName.trim().length === 0) {
        errors.push('Tên bài test không được để trống');
    } else if (data.testName.length > 255) {
        errors.push('Tên bài test quá dài (tối đa 255 ký tự)');
    }

    if (data.assignee && typeof data.assignee !== 'string') {
        errors.push('PIC không hợp lệ');
    }
    if (data.chamber && typeof data.chamber !== 'string') {
        errors.push('Chamber không hợp lệ');
    }
    if (data.status && !['Khởi tạo', 'Đang Test', 'Tạm dừng', 'Hoàn thành', 'NG (Lỗi)'].includes(data.status)) {
        errors.push('Trạng thái không hợp lệ');
    }

    if (data.items) {
        if (!Array.isArray(data.items)) {
            errors.push('Items phải là mảng');
        } else {
            data.items.forEach((item, idx) => {
                if (!item.name || typeof item.name !== 'string') {
                    errors.push(`Item ${idx}: tên không hợp lệ`);
                }
                if (typeof item.qty !== 'number' || item.qty <= 0) {
                    errors.push(`Item ${idx}: số lượng phải > 0`);
                }
            });
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
}

function getProjectWithRelations(projectId) {
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    if (!project) return null;
    
    project.items = db.prepare('SELECT id, name, qty FROM items WHERE projectId = ? ORDER BY rowid').all(projectId);
    project.tasks = db.prepare('SELECT id, text, createdBy, createdAt FROM tasks WHERE projectId = ? ORDER BY createdAt DESC').all(projectId);
    project.comments = db.prepare('SELECT id, text, author, createdAt FROM comments WHERE projectId = ? ORDER BY createdAt DESC').all(projectId);
    
    return project;
}

function getAllProjects() {
    const projects = db.prepare('SELECT * FROM projects ORDER BY createdAt DESC').all();
    return projects.map(p => getProjectWithRelations(p.id)).filter(p => p);
}

// ==========================================
// AUTH MIDDLEWARE
// ==========================================

function verifyToken(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ error: 'Không có token' });
    }
    
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.userId = decoded.userId;
        req.username = decoded.username;
        req.role = decoded.role;
        next();
    } catch (e) {
        return res.status(401).json({ error: 'Token không hợp lệ' });
    }
}

function isAdmin(req, res, next) {
    if (req.role !== 'admin') {
        return res.status(403).json({ error: 'Bạn không có quyền' });
    }
    next();
}

// ==========================================
// AUTH ENDPOINTS
// ==========================================

app.post('/api/auth/register', (req, res) => {
    try {
        const { username, password, email } = req.body;
        
        if (!username || !password || !email) {
            return res.status(400).json({ error: 'Thiếu username, password hoặc email' });
        }
        
        if (username.length < 3 || password.length < 6) {
            return res.status(400).json({ error: 'Username tối thiểu 3 ký tự, password 6 ký tự' });
        }
        
        try {
            const newUser = {
                id: uuidv4(),
                username,
                email,
                password: bcrypt.hashSync(password, 10),
                role: 'user',
                createdAt: new Date().toISOString()
            };
            
            db.prepare(`
                INSERT INTO users (id, username, email, password, role, createdAt)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(newUser.id, newUser.username, newUser.email, newUser.password, newUser.role, newUser.createdAt);
            
            const token = jwt.sign({
                userId: newUser.id,
                username: newUser.username,
                role: newUser.role
            }, JWT_SECRET, { expiresIn: '7d' });
            
            res.status(201).json({
                message: 'Đăng ký thành công',
                token,
                user: {
                    id: newUser.id,
                    username: newUser.username,
                    email: newUser.email,
                    role: newUser.role
                }
            });
        } catch (e) {
            if (e.message.includes('UNIQUE')) {
                return res.status(400).json({ error: 'Username hoặc email đã tồn tại' });
            }
            throw e;
        }
    } catch (error) {
        console.error('[POST /api/auth/register]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { username, password } = req.body;
        
        if (!username || !password) {
            return res.status(400).json({ error: 'Thiếu username hoặc password' });
        }
        
        const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
        
        if (!user || !bcrypt.compareSync(password, user.password)) {
            return res.status(401).json({ error: 'Username hoặc password không đúng' });
        }
        
        const token = jwt.sign({
            userId: user.id,
            username: user.username,
            role: user.role
        }, JWT_SECRET, { expiresIn: '7d' });
        
        res.json({
            message: 'Đăng nhập thành công',
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('[POST /api/auth/login]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.post('/api/auth/logout', verifyToken, (req, res) => {
    res.json({ message: 'Đăng xuất thành công' });
});

app.get('/api/auth/me', verifyToken, (req, res) => {
    try {
        const user = db.prepare('SELECT id, username, email, role FROM users WHERE id = ?').get(req.userId);
        
        if (!user) {
            return res.status(404).json({ error: 'User không tìm thấy' });
        }
        
        res.json(user);
    } catch (error) {
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// PROJECTS ENDPOINTS
// ==========================================

app.get('/api/projects', verifyToken, (req, res) => {
    try {
        const projects = getAllProjects();
        res.json(projects);
    } catch (error) {
        console.error('[GET /api/projects]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.post('/api/projects', verifyToken, (req, res) => {
    try {
        const validation = validateProjectInput(req.body);
        if (!validation.valid) {
            return res.status(400).json({ error: validation.errors[0] });
        }

        const projectId = uuidv4();
        const now = new Date().toISOString();
        
        const stmt = db.prepare(`
            INSERT INTO projects (
                id, name, testName, assignee, assigneeColor, status,
                receiveDate, startTestDate, completionDate, chamber, notes,
                createdBy, updatedBy, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        stmt.run(
            projectId,
            sanitizeString(req.body.name),
            sanitizeString(req.body.testName),
            sanitizeString(req.body.assignee || ''),
            req.body.assigneeColor || '#6366f1',
            req.body.status || 'Khởi tạo',
            req.body.receiveDate || '',
            req.body.startTestDate || '',
            req.body.completionDate || '',
            sanitizeString(req.body.chamber || ''),
            req.body.notes || '',
            req.username,
            req.username,
            now,
            now
        );

        if (req.body.items && Array.isArray(req.body.items)) {
            const itemStmt = db.prepare(`
                INSERT INTO items (id, projectId, name, qty)
                VALUES (?, ?, ?, ?)
            `);
            
            req.body.items.forEach(item => {
                itemStmt.run(uuidv4(), projectId, item.name, item.qty);
            });
        }

        const taskStmt = db.prepare(`
            INSERT INTO tasks (id, projectId, text, createdBy, createdAt)
            VALUES (?, ?, ?, ?, ?)
        `);
        taskStmt.run(uuidv4(), projectId, 'Khởi tạo dự án', req.username, now);
        
        const project = getProjectWithRelations(projectId);
        res.status(201).json(project);
    } catch (error) {
        console.error('[POST /api/projects]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.put('/api/projects/:id', verifyToken, (req, res) => {
    try {
        const { id } = req.params;
        const validation = validateProjectInput(req.body);
        if (!validation.valid) {
            return res.status(400).json({ error: validation.errors[0] });
        }

        const now = new Date().toISOString();
        
        const stmt = db.prepare(`
            UPDATE projects SET
                name = ?, testName = ?, assignee = ?, assigneeColor = ?,
                status = ?, receiveDate = ?, startTestDate = ?,
                completionDate = ?, chamber = ?, notes = ?,
                updatedBy = ?, updatedAt = ?
            WHERE id = ?
        `);
        
        const result = stmt.run(
            sanitizeString(req.body.name),
            sanitizeString(req.body.testName),
            sanitizeString(req.body.assignee || ''),
            req.body.assigneeColor || '#6366f1',
            req.body.status || 'Khởi tạo',
            req.body.receiveDate || '',
            req.body.startTestDate || '',
            req.body.completionDate || '',
            sanitizeString(req.body.chamber || ''),
            req.body.notes || '',
            req.username,
            now,
            id
        );
        
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Không tìm thấy project' });
        }
        
        if (req.body.items) {
            db.prepare('DELETE FROM items WHERE projectId = ?').run(id);
            const itemStmt = db.prepare(`
                INSERT INTO items (id, projectId, name, qty)
                VALUES (?, ?, ?, ?)
            `);
            req.body.items.forEach(item => {
                itemStmt.run(uuidv4(), id, item.name, item.qty);
            });
        }
        
        const project = getProjectWithRelations(id);
        res.json(project);
    } catch (error) {
        console.error('[PUT /api/projects/:id]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.delete('/api/projects/:id', verifyToken, isAdmin, (req, res) => {
    try {
        const { id } = req.params;
        const stmt = db.prepare('DELETE FROM projects WHERE id = ?');
        const result = stmt.run(id);
        
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Không tìm thấy project' });
        }
        
        res.json({ success: true, message: 'Đã xóa project' });
    } catch (error) {
        console.error('[DELETE /api/projects/:id]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// TASKS ENDPOINTS
// ==========================================

app.post('/api/projects/:id/tasks', verifyToken, (req, res) => {
    try {
        const { id } = req.params;
        const { task } = req.body;
        
        if (!task || typeof task !== 'string' || task.trim().length === 0) {
            return res.status(400).json({ error: 'Task không được để trống' });
        }
        
        if (task.length > 500) {
            return res.status(400).json({ error: 'Task quá dài (tối đa 500 ký tự)' });
        }
        
        const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
        if (!project) {
            return res.status(404).json({ error: 'Không tìm thấy project' });
        }
        
        const taskId = uuidv4();
        const now = new Date().toISOString();
        
        db.prepare(`
            INSERT INTO tasks (id, projectId, text, createdBy, createdAt)
            VALUES (?, ?, ?, ?, ?)
        `).run(taskId, id, task, req.username, now);
        
        db.prepare(`
            UPDATE projects SET updatedBy = ?, updatedAt = ? WHERE id = ?
        `).run(req.username, now, id);
        
        const projectWithRelations = getProjectWithRelations(id);
        res.json(projectWithRelations);
    } catch (error) {
        console.error('[POST /api/projects/:id/tasks]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// COMMENTS ENDPOINTS
// ==========================================

app.post('/api/projects/:id/comments', verifyToken, (req, res) => {
    try {
        const { id } = req.params;
        const { text } = req.body;
        
        if (!text || typeof text !== 'string' || text.trim().length === 0) {
            return res.status(400).json({ error: 'Comment không được để trống' });
        }
        
        const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
        if (!project) {
            return res.status(404).json({ error: 'Không tìm thấy project' });
        }
        
        const commentId = uuidv4();
        const now = new Date().toISOString();
        
        db.prepare(`
            INSERT INTO comments (id, projectId, text, author, createdAt)
            VALUES (?, ?, ?, ?, ?)
        `).run(commentId, id, text, req.username, now);
        
        db.prepare(`
            UPDATE projects SET updatedBy = ?, updatedAt = ? WHERE id = ?
        `).run(req.username, now, id);
        
        const projectWithRelations = getProjectWithRelations(id);
        res.json(projectWithRelations);
    } catch (error) {
        console.error('[POST /api/projects/:id/comments]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// ADMIN ENDPOINTS
// ==========================================

app.get('/api/admin/users', verifyToken, isAdmin, (req, res) => {
    try {
        const users = db.prepare('SELECT id, username, email, role, createdAt FROM users').all();
        res.json(users);
    } catch (error) {
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.put('/api/admin/users/:userId/role', verifyToken, isAdmin, (req, res) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;
        
        if (!['admin', 'user'].includes(role)) {
            return res.status(400).json({ error: 'Role không hợp lệ' });
        }
        
        const stmt = db.prepare('UPDATE users SET role = ? WHERE id = ?');
        const result = stmt.run(role, userId);
        
        if (result.changes === 0) {
            return res.status(404).json({ error: 'User không tìm thấy' });
        }
        
        const user = db.prepare('SELECT id, username, email, role FROM users WHERE id = ?').get(userId);
        res.json({ message: 'Cập nhật role thành công', user });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.delete('/api/admin/users/:userId', verifyToken, isAdmin, (req, res) => {
    try {
        const { userId } = req.params;
        const stmt = db.prepare('DELETE FROM users WHERE id = ?');
        const result = stmt.run(userId);
        
        if (result.changes === 0) {
            return res.status(404).json({ error: 'User không tìm thấy' });
        }
        
        res.json({ success: true, message: 'Đã xóa user' });
    } catch (error) {
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// STATISTICS ENDPOINTS
// ==========================================

app.get('/api/statistics', verifyToken, (req, res) => {
    try {
        const stats = {
            totalProjects: db.prepare('SELECT COUNT(*) as count FROM projects').get().count,
            completedProjects: db.prepare("SELECT COUNT(*) as count FROM projects WHERE status = 'Hoàn thành'").get().count,
            overdueProjects: db.prepare("SELECT COUNT(*) as count FROM projects WHERE completionDate < DATE('now') AND status != 'Hoàn thành' AND completionDate != ''").get().count,
            totalUsers: db.prepare('SELECT COUNT(*) as count FROM users').get().count,
            projectsByStatus: db.prepare(`
                SELECT status, COUNT(*) as count FROM projects GROUP BY status
            `).all(),
            projectsByChamber: db.prepare(`
                SELECT chamber, COUNT(*) as count FROM projects WHERE chamber != '' GROUP BY chamber ORDER BY count DESC
            `).all(),
            topAssignees: db.prepare(`
                SELECT assignee, COUNT(*) as count FROM projects WHERE assignee != '' GROUP BY assignee ORDER BY count DESC LIMIT 5
            `).all()
        };
        
        res.json(stats);
    } catch (error) {
        console.error('[GET /api/statistics]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// BACKUP & RESTORE
// ==========================================

app.post('/api/backup', verifyToken, isAdmin, (req, res) => {
    try {
        const backup = {
            timestamp: new Date().toISOString(),
            version: '3.1.0',
            data: {
                users: db.prepare('SELECT id, username, email, role, createdAt FROM users').all(),
                projects: getAllProjects()
            }
        };
        
        const backupFileName = `backup_${Date.now()}.json`;
        const backupDir = path.join(__dirname, 'backups');
        const backupPath = path.join(backupDir, backupFileName);
        
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }
        
        fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2));
        
        res.json({
            message: 'Backup thành công',
            fileName: backupFileName,
            timestamp: backup.timestamp
        });
    } catch (error) {
        console.error('[POST /api/backup]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.get('/api/backups', verifyToken, isAdmin, (req, res) => {
    try {
        const backupDir = path.join(__dirname, 'backups');
        
        if (!fs.existsSync(backupDir)) {
            return res.json([]);
        }
        
        const files = fs.readdirSync(backupDir)
            .filter(f => f.startsWith('backup_') && f.endsWith('.json'))
            .map(f => ({
                fileName: f,
                createdAt: new Date(parseInt(f.replace('backup_', '').replace('.json', ''))).toISOString(),
                size: ((fs.statSync(path.join(backupDir, f)).size / 1024).toFixed(2)) + ' KB'
            }))
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        
        res.json(files);
    } catch (error) {
        console.error('[GET /api/backups]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.post('/api/restore', verifyToken, isAdmin, (req, res) => {
    try {
        const { fileName } = req.body;
        
        if (!fileName || !fileName.match(/^backup_\d+\.json$/)) {
            return res.status(400).json({ error: 'Tên file không hợp lệ' });
        }
        
        const backupPath = path.join(__dirname, 'backups', fileName);
        
        if (!fs.existsSync(backupPath)) {
            return res.status(404).json({ error: 'File backup không tồn tại' });
        }
        
        const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
        
        db.prepare('DELETE FROM comments').run();
        db.prepare('DELETE FROM tasks').run();
        db.prepare('DELETE FROM items').run();
        db.prepare('DELETE FROM projects').run();
        db.prepare('DELETE FROM users').run();
        
        const userStmt = db.prepare(`
            INSERT INTO users (id, username, email, password, role, createdAt)
            VALUES (?, ?, ?, ?, ?, ?)
        `);
        
        backup.data.users.forEach(user => {
            const defaultPassword = bcrypt.hashSync('123456', 10);
            userStmt.run(user.id, user.username, user.email, defaultPassword, user.role, user.createdAt);
        });
        
        const projectStmt = db.prepare(`
            INSERT INTO projects (
                id, name, testName, assignee, assigneeColor, status,
                receiveDate, startTestDate, completionDate, chamber, notes,
                createdBy, updatedBy, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        const itemStmt = db.prepare(`
            INSERT INTO items (id, projectId, name, qty)
            VALUES (?, ?, ?, ?)
        `);
        
        const taskStmt = db.prepare(`
            INSERT INTO tasks (id, projectId, text, createdBy, createdAt)
            VALUES (?, ?, ?, ?, ?)
        `);
        
        const commentStmt = db.prepare(`
            INSERT INTO comments (id, projectId, text, author, createdAt)
            VALUES (?, ?, ?, ?, ?)
        `);
        
        backup.data.projects.forEach(project => {
            projectStmt.run(
                project.id,
                project.name,
                project.testName,
                project.assignee,
                project.assigneeColor,
                project.status,
                project.receiveDate,
                project.startTestDate,
                project.completionDate,
                project.chamber,
                project.notes,
                project.createdBy,
                project.updatedBy,
                project.createdAt,
                project.updatedAt
            );
            
            project.items?.forEach(item => {
                itemStmt.run(uuidv4(), project.id, item.name, item.qty);
            });
            
            project.tasks?.forEach(task => {
                taskStmt.run(uuidv4(), project.id, task.text, task.createdBy || 'System', task.createdAt);
            });
            
            project.comments?.forEach(comment => {
                commentStmt.run(uuidv4(), project.id, comment.text, comment.author, comment.createdAt);
            });
        });
        
        res.json({
            message: 'Restore thành công',
            timestamp: backup.timestamp
        });
    } catch (error) {
        console.error('[POST /api/restore]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

app.get('/api/download-backup/:fileName', verifyToken, isAdmin, (req, res) => {
    try {
        const { fileName } = req.params;
        
        if (!fileName || !fileName.match(/^backup_\d+\.json$/)) {
            return res.status(400).json({ error: 'Tên file không hợp lệ' });
        }
        
        const backupPath = path.join(__dirname, 'backups', fileName);
        
        if (!fs.existsSync(backupPath)) {
            return res.status(404).json({ error: 'File backup không tồn tại' });
        }
        
        res.download(backupPath, fileName);
    } catch (error) {
        console.error('[GET /api/download-backup/:fileName]', error);
        res.status(500).json({ error: 'Lỗi server' });
    }
});

// ==========================================
// HEALTH CHECK
// ==========================================
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// ==========================================
// ERROR HANDLING
// ==========================================
app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint không tồn tại' });
});

app.use((err, req, res, next) => {
    console.error('[UNCAUGHT ERROR]', err);
    res.status(500).json({ error: 'Lỗi server nội bộ' });
});

// ==========================================
// START SERVER
// ==========================================
app.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════╗
║   🚀 Lab Manager V3.0+ Running            ║
║   📍 http://localhost:${PORT}                  ║
║   🔐 Environment: ${NODE_ENV}              ║
║   💾 Database: SQLite                      ║
║   ✨ Features: 10 Advanced Features        ║
╚════════════════════════════════════════════╝
    `);
});

module.exports = app;