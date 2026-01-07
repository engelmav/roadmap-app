const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const chokidar = require('chokidar');
const { syncFromS3, checkS3Version, debouncedSync } = require('./s3-sync');

const app = express();
const PORT = 3001;

// Initialize S3 sync on startup
async function initializeDatabase() {
  console.log('🚀 Initializing roadmap app with S3 sync...');
  
  // Check if S3 has a newer version
  const s3IsNewer = await checkS3Version();
  if (s3IsNewer) {
    await syncFromS3();
  }
  
  // Set up file watcher for automatic sync
  const watcher = chokidar.watch('roadmap.db', {
    ignored: /^\./, 
    persistent: true,
    ignoreInitial: true
  });
  
  watcher.on('change', () => {
    console.log('📝 Database changed, scheduling S3 sync...');
    debouncedSync();
  });
  
  console.log('👀 File watcher active - changes will auto-sync to S3');
}

// Initialize SQLite database
const db = new sqlite3.Database('roadmap.db');

// Create tables
db.serialize(() => {
  // Create projects table
  db.run(`CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Create epics table
  db.run(`CREATE TABLE IF NOT EXISTS epics (
    id TEXT PRIMARY KEY,
    number INTEGER UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    project_id INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects (id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'NOT_STARTED',
    user_story TEXT,
    acceptance_criteria TEXT,
    business_rules TEXT,
    epic_id TEXT,
    project_id INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (epic_id) REFERENCES epics (id),
    FOREIGN KEY (project_id) REFERENCES projects (id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    story_id TEXT,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'NOT_STARTED',
    requirements TEXT,
    dependencies TEXT,
    size TEXT,
    files_to_modify TEXT,
    status_tracking TEXT,
    commit_hash TEXT,
    notes TEXT,
    deleted BOOLEAN DEFAULT 0,
    project_id INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (story_id) REFERENCES stories (id),
    FOREIGN KEY (project_id) REFERENCES projects (id)
  )`);
  
  // Add notes column if it doesn't exist (migration)
  db.run(`ALTER TABLE tasks ADD COLUMN notes TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Migration error:', err.message);
    } else if (!err) {
      console.log('Added notes column to tasks table');
    }
  });

  // Add deleted column if it doesn't exist (migration)
  db.run(`ALTER TABLE tasks ADD COLUMN deleted BOOLEAN DEFAULT 0`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Migration error:', err.message);
    } else if (!err) {
      console.log('Added deleted column to tasks table');
    }
  });

  // Add project_id columns (migration)
  db.run(`ALTER TABLE epics ADD COLUMN project_id INTEGER DEFAULT 1`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Epic project_id migration error:', err.message);
    }
  });

  db.run(`ALTER TABLE stories ADD COLUMN project_id INTEGER DEFAULT 1`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Story project_id migration error:', err.message);
    }
  });

  db.run(`ALTER TABLE tasks ADD COLUMN project_id INTEGER DEFAULT 1`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Task project_id migration error:', err.message);
    }
  });

  // Backpopulate with "All Fur Dogs" project
  db.run(`INSERT OR IGNORE INTO projects (id, name) VALUES (1, 'All Fur Dogs')`, (err) => {
    if (err) {
      console.error('Project backpopulation error:', err.message);
    } else {
      console.log('Backpopulated with All Fur Dogs project');
    }
  });

  // Add current work tracking table
  db.run(`CREATE TABLE IF NOT EXISTS current_work (
    id INTEGER PRIMARY KEY,
    current_story_id TEXT,
    current_task_id TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (current_story_id) REFERENCES stories (id),
    FOREIGN KEY (current_task_id) REFERENCES tasks (id)
  )`);

  // Add priority to stories
  db.run(`ALTER TABLE stories ADD COLUMN priority INTEGER DEFAULT 0`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Priority migration error:', err.message);
    }
  });

  // Add epic_id to stories (migration)
  db.run(`ALTER TABLE stories ADD COLUMN epic_id TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Epic migration error:', err.message);
    }
  });
});

app.use(express.json());
app.use(express.static('public'));

// API Routes

// Project endpoints
app.get('/api/projects', (req, res) => {
  db.all('SELECT * FROM projects ORDER BY id', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/projects', (req, res) => {
  const { name } = req.body;
  db.run('INSERT INTO projects (name) VALUES (?)', [name], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: this.lastID, name });
  });
});

// Epic endpoints
app.get('/api/epics', (req, res) => {
  const projectId = req.query.project_id || 1;
  db.all('SELECT * FROM epics WHERE project_id = ? ORDER BY number', [projectId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/epics', (req, res) => {
  const { id, number, title, description } = req.body;
  db.run('INSERT INTO epics (id, number, title, description) VALUES (?, ?, ?, ?)', 
    [id, number, title, description], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id, number, title, description });
  });
});

app.get('/api/stories', (req, res) => {
  const projectId = req.query.project_id || 1;
  db.all(`SELECT s.*, e.title as epic_title, e.number as epic_number, p.name as project_name
          FROM stories s 
          LEFT JOIN epics e ON s.epic_id = e.id 
          LEFT JOIN projects p ON s.project_id = p.id
          WHERE s.project_id = ?
          ORDER BY s.id DESC`, [projectId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/api/tasks/:storyId', (req, res) => {
  db.all('SELECT * FROM tasks WHERE story_id = ? AND deleted = 0 ORDER BY id', [req.params.storyId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/stories', (req, res) => {
  const { name, user_story, acceptance_criteria, business_rules, epic_id } = req.body;
  
  // Get next available ID
  db.get('SELECT id FROM stories ORDER BY CAST(id AS INTEGER) DESC LIMIT 1', (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const nextId = row ? String(parseInt(row.id) + 1).padStart(3, '0') : '001';
    
    db.run(
      'INSERT INTO stories (id, name, user_story, acceptance_criteria, business_rules, epic_id) VALUES (?, ?, ?, ?, ?, ?)',
      [nextId, name, user_story, acceptance_criteria, business_rules, epic_id || null],
      function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: nextId });
      }
    );
  });
});

app.post('/api/tasks', (req, res) => {
  // Get next available ID for this story
  const { story_id, name, requirements, dependencies, size, files_to_modify, notes } = req.body;
  
  console.log('Received POST /api/tasks payload:', req.body);
  
  db.get('SELECT id FROM tasks WHERE story_id = ? ORDER BY CAST(SUBSTR(id, INSTR(id, ".") + 1) AS INTEGER) DESC LIMIT 1', [story_id], (err, row) => {
    if (err) {
      console.error('Database error:', err.message);
      return res.status(500).json({ 
        error: err.message,
        expectedPayload: {
          story_id: "string (required)",
          name: "string (required)",
          requirements: "string (optional)",
          dependencies: "string (optional)", 
          size: "string (optional)",
          files_to_modify: "string (optional)",
          notes: "string (optional)"
        },
        receivedPayload: req.body
      });
    }
    
    let nextTaskNum = 1;
    if (row) {
      const lastTaskId = row.id;
      const lastNum = parseInt(lastTaskId.split('.')[1] || '0');
      nextTaskNum = lastNum + 1;
    }
    
    const nextId = `${story_id}.${nextTaskNum}`;
    
    db.run(
      'INSERT INTO tasks (id, story_id, name, requirements, dependencies, size, files_to_modify, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [nextId, story_id, name, requirements, dependencies, size, files_to_modify, notes],
      function(err) {
        if (err) {
          console.error('Database error:', err.message);
          return res.status(500).json({ 
            error: err.message,
            expectedPayload: {
              story_id: "string (required)",
              name: "string (required)", 
              requirements: "string (optional)",
              dependencies: "string (optional)",
              size: "string (optional)", 
              files_to_modify: "string (optional)",
              notes: "string (optional)"
            },
            receivedPayload: req.body
          });
        }
        res.json({ id: nextId });
      }
    );
  });
});

app.put('/api/stories/:id/status', (req, res) => {
  const { status } = req.body;
  db.run('UPDATE stories SET status = ? WHERE id = ?', [status, req.params.id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

app.put('/api/stories/:id', (req, res) => {
  const { name, user_story, acceptance_criteria, business_rules, epic_id } = req.body;
  db.run(
    'UPDATE stories SET name = ?, user_story = ?, acceptance_criteria = ?, business_rules = ?, epic_id = ? WHERE id = ?',
    [name, user_story, acceptance_criteria, business_rules, epic_id, req.params.id],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      if (this.changes === 0) return res.status(404).json({ error: 'Story not found' });
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

app.patch('/api/stories/:id', (req, res) => {
  const { name, user_story, acceptance_criteria, business_rules, epic_id, project_id } = req.body;
  
  // Build dynamic update query for only provided fields
  const updates = [];
  const values = [];
  
  if (name !== undefined) { updates.push('name = ?'); values.push(name); }
  if (user_story !== undefined) { updates.push('user_story = ?'); values.push(user_story); }
  if (acceptance_criteria !== undefined) { updates.push('acceptance_criteria = ?'); values.push(acceptance_criteria); }
  if (business_rules !== undefined) { updates.push('business_rules = ?'); values.push(business_rules); }
  if (epic_id !== undefined) { updates.push('epic_id = ?'); values.push(epic_id); }
  if (project_id !== undefined) { updates.push('project_id = ?'); values.push(project_id); }
  
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }
  
  values.push(req.params.id);
  
  db.run(
    `UPDATE stories SET ${updates.join(', ')} WHERE id = ?`,
    values,
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      if (this.changes === 0) return res.status(404).json({ error: 'Story not found' });
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

app.put('/api/tasks/:id', (req, res) => {
  const { name, requirements, dependencies, size, files_to_modify, status, commit_hash, status_tracking, notes, project_id } = req.body;
  
  // Log the received payload for debugging
  console.log('Received PUT /api/tasks/:id payload:', req.body);
  
  // Build dynamic update query for only provided fields
  const updates = [];
  const values = [];
  
  if (name !== undefined) { updates.push('name = ?'); values.push(name); }
  if (requirements !== undefined) { updates.push('requirements = ?'); values.push(requirements); }
  if (dependencies !== undefined) { updates.push('dependencies = ?'); values.push(dependencies); }
  if (size !== undefined) { updates.push('size = ?'); values.push(size); }
  if (files_to_modify !== undefined) { updates.push('files_to_modify = ?'); values.push(files_to_modify); }
  if (status !== undefined) { updates.push('status = ?'); values.push(status); }
  if (commit_hash !== undefined) { updates.push('commit_hash = ?'); values.push(commit_hash); }
  if (status_tracking !== undefined) { updates.push('status_tracking = ?'); values.push(status_tracking); }
  if (notes !== undefined) { updates.push('notes = ?'); values.push(notes); }
  if (project_id !== undefined) { updates.push('project_id = ?'); values.push(project_id); }
  
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }
  
  values.push(req.params.id);
  
  db.run(
    `UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`,
    values,
    function(err) {
      if (err) {
        console.error('Database error:', err.message);
        return res.status(500).json({ 
          error: err.message,
          expectedPayload: {
            name: "string (optional)",
            requirements: "string (optional)",
            dependencies: "string (optional)",
            size: "string (optional)",
            files_to_modify: "string (optional)",
            status: "string (optional)",
            commit_hash: "string (optional)", 
            status_tracking: "string (optional)",
            notes: "string (optional)"
          },
          receivedPayload: req.body
        });
      }
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

app.patch('/api/tasks/:id', (req, res) => {
  const { name, requirements, dependencies, size, files_to_modify, status, commit_hash, status_tracking, notes } = req.body;
  
  // Build dynamic update query for only provided fields
  const updates = [];
  const values = [];
  
  if (name !== undefined) { updates.push('name = ?'); values.push(name); }
  if (requirements !== undefined) { updates.push('requirements = ?'); values.push(requirements); }
  if (dependencies !== undefined) { updates.push('dependencies = ?'); values.push(dependencies); }
  if (size !== undefined) { updates.push('size = ?'); values.push(size); }
  if (files_to_modify !== undefined) { updates.push('files_to_modify = ?'); values.push(files_to_modify); }
  if (status !== undefined) { updates.push('status = ?'); values.push(status); }
  if (commit_hash !== undefined) { updates.push('commit_hash = ?'); values.push(commit_hash); }
  if (status_tracking !== undefined) { updates.push('status_tracking = ?'); values.push(status_tracking); }
  if (notes !== undefined) { updates.push('notes = ?'); values.push(notes); }
  
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }
  
  values.push(req.params.id);
  
  db.run(
    `UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`,
    values,
    function(err) {
      if (err) {
        console.error('Database error:', err.message);
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

// Soft-delete task endpoint
app.delete('/api/tasks/:id', (req, res) => {
  db.run(
    'UPDATE tasks SET deleted = 1 WHERE id = ?',
    [req.params.id],
    function(err) {
      if (err) {
        console.error('Database error:', err.message);
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

// Current work tracking endpoints
app.get('/api/current-work', (req, res) => {
  db.get('SELECT * FROM current_work ORDER BY updated_at DESC LIMIT 1', (err, currentWork) => {
    if (err) return res.status(500).json({ error: err.message });
    
    if (!currentWork) {
      return res.json({ current_story: null, current_task: null, next_tasks: [] });
    }
    
    // Get current story and task details
    db.get('SELECT * FROM stories WHERE id = ?', [currentWork.current_story_id], (err, story) => {
      if (err) return res.status(500).json({ error: err.message });
      
      db.get('SELECT * FROM tasks WHERE id = ?', [currentWork.current_task_id], (err, task) => {
        if (err) return res.status(500).json({ error: err.message });
        
        // Get next available tasks
        db.all('SELECT * FROM tasks WHERE status = "NOT_STARTED" ORDER BY id LIMIT 3', (err, nextTasks) => {
          if (err) return res.status(500).json({ error: err.message });
          
          res.json({
            current_story: story,
            current_task: task,
            next_tasks: nextTasks
          });
        });
      });
    });
  });
});

app.post('/api/current-work', (req, res) => {
  const { story_id, task_id } = req.body;
  
  // Clear existing current work
  db.run('DELETE FROM current_work', (err) => {
    if (err) return res.status(500).json({ error: err.message });
    
    // Set new current work
    db.run(
      'INSERT INTO current_work (current_story_id, current_task_id) VALUES (?, ?)',
      [story_id, task_id],
      function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, id: this.lastID });
      }
    );
  });
});

app.get('/api/dashboard', (req, res) => {
  const dashboard = {};
  
  // Get in progress stories
  db.all('SELECT * FROM stories WHERE status = "IN_PROGRESS"', (err, inProgress) => {
    if (err) return res.status(500).json({ error: err.message });
    dashboard.in_progress = inProgress;
    
    // Get not started stories
    db.all('SELECT * FROM stories WHERE status = "NOT_STARTED" ORDER BY priority DESC, id', (err, notStarted) => {
      if (err) return res.status(500).json({ error: err.message });
      dashboard.not_started = notStarted;
      
      // Get completed tasks from today
      db.all(`SELECT * FROM tasks WHERE status = "COMPLETED" 
              AND date(created_at) = date('now')`, (err, completedToday) => {
        if (err) return res.status(500).json({ error: err.message });
        dashboard.completed_today = completedToday;
        
        // Get next available tasks
        db.all('SELECT * FROM tasks WHERE status = "NOT_STARTED" ORDER BY id LIMIT 5', (err, nextTasks) => {
          if (err) return res.status(500).json({ error: err.message });
          dashboard.next_available = nextTasks;
          
          res.json(dashboard);
        });
      });
    });
  });
});

// Markdown rendering endpoint
app.post('/api/markdown', (req, res) => {
  const { text } = req.body;
  try {
    const html = marked(text || '');
    res.json({ html });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Fix task ID endpoint (temporary)
app.post('/api/fix-task', (req, res) => {
  const { story_id, new_id, status, notes } = req.body;
  
  db.run(
    'UPDATE tasks SET id = ?, status = ?, notes = ? WHERE story_id = ? AND id IS NULL',
    [new_id, status, notes, story_id],
    function(err) {
      if (err) {
        console.error('Fix task error:', err.message);
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

// Help endpoint with usage instructions
app.get('/api/help', (req, res) => {
  res.json({
    title: "Roadmap App API Usage",
    endpoints: {
      "Check Current Work": {
        "Get current task": "GET /api/current-work",
        "Get dashboard": "GET /api/dashboard", 
        "Set current work": "POST /api/current-work with {story_id, task_id}"
      },
      "Stories": {
        "List all stories": "GET /api/stories",
        "Get story by ID": "GET /api/stories/:id",
        "Create story": "POST /api/stories with {name, user_story, acceptance_criteria, priority?, status?, story_points?}",
        "Update story": "PUT /api/stories/:id",
        "Update story status": "PUT /api/stories/:id/status with {status}"
      },
      "Tasks": {
        "Get tasks for story": "GET /api/tasks/:story_id",
        "Create task": "POST /api/tasks with {story_id, name, requirements?, dependencies?, size?, files_to_modify?, notes?}",
        "Update task": "PUT /api/tasks/:id",
        "Update task status": "PUT /api/tasks/:id/status with {status}"
      }
    },
    examples: {
      "Create Story": {
        "method": "POST",
        "url": "/api/stories",
        "body": {
          "name": "Story Title",
          "user_story": "As a [role], I want [goal] so that [benefit]",
          "acceptance_criteria": "Given/When/Then format criteria",
          "priority": "HIGH|MEDIUM|LOW",
          "status": "NOT_STARTED",
          "story_points": 5
        }
      },
      "Query Stories": {
        "All stories": "curl -s http://localhost:3001/api/stories | jq '.'",
        "By status": "curl -s http://localhost:3001/api/stories | jq '.[] | select(.status == \"NOT_STARTED\")'",
        "Specific story": "curl -s http://localhost:3001/api/stories | jq '.[] | select(.id == \"024\")'"
      }
    },
    quickStart: [
      "Start roadmap app: cd ../roadmap-app && npm start",
      "View in browser: http://localhost:3001",
      "Get help: curl http://localhost:3001/api/help"
    ]
  });
});

// Delete story endpoint
app.delete('/api/stories/:id', (req, res) => {
  db.run(
    'DELETE FROM stories WHERE id = ?',
    [req.params.id],
    function(err) {
      if (err) {
        console.error('Database error:', err.message);
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, rowsAffected: this.changes });
    }
  );
});

app.listen(PORT, async () => {
  console.log(`Roadmap app running on http://localhost:${PORT}`);
  await initializeDatabase();
});
