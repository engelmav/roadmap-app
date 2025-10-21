const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3001;

// Initialize SQLite database
const db = new sqlite3.Database('roadmap.db');

// Create tables
db.serialize(() => {
  // Create epics table
  db.run(`CREATE TABLE IF NOT EXISTS epics (
    id TEXT PRIMARY KEY,
    number INTEGER UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'NOT_STARTED',
    user_story TEXT,
    acceptance_criteria TEXT,
    business_rules TEXT,
    epic_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (epic_id) REFERENCES epics (id)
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
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (story_id) REFERENCES stories (id)
  )`);
  
  // Add notes column if it doesn't exist (migration)
  db.run(`ALTER TABLE tasks ADD COLUMN notes TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Migration error:', err.message);
    } else if (!err) {
      console.log('Added notes column to tasks table');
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

// Epic endpoints
app.get('/api/epics', (req, res) => {
  db.all('SELECT * FROM epics ORDER BY number', (err, rows) => {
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
  db.all(`SELECT s.*, e.title as epic_title, e.number as epic_number 
          FROM stories s 
          LEFT JOIN epics e ON s.epic_id = e.id 
          ORDER BY s.id`, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/api/tasks/:storyId', (req, res) => {
  db.all('SELECT * FROM tasks WHERE story_id = ? ORDER BY id', [req.params.storyId], (err, rows) => {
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
  const { name, user_story, acceptance_criteria, business_rules, epic_id } = req.body;
  
  // Build dynamic update query for only provided fields
  const updates = [];
  const values = [];
  
  if (name !== undefined) { updates.push('name = ?'); values.push(name); }
  if (user_story !== undefined) { updates.push('user_story = ?'); values.push(user_story); }
  if (acceptance_criteria !== undefined) { updates.push('acceptance_criteria = ?'); values.push(acceptance_criteria); }
  if (business_rules !== undefined) { updates.push('business_rules = ?'); values.push(business_rules); }
  if (epic_id !== undefined) { updates.push('epic_id = ?'); values.push(epic_id); }
  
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
  const { name, requirements, dependencies, size, files_to_modify, status, commit_hash, status_tracking, notes } = req.body;
  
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

app.listen(PORT, () => {
  console.log(`Roadmap app running on http://localhost:${PORT}`);
});
