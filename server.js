// server.js
const express = require("express");
const bodyParser = require("body-parser");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const app = express();
const PORT = 8080;

const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const TODOS_FILE = path.join(DATA_DIR, "todos.json");

// Ensure data folder and files exist
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]");
if (!fs.existsSync(TODOS_FILE)) fs.writeFileSync(TODOS_FILE, "[]");

// Helpers - sync file operations for simplicity
function loadUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
  } catch (e) {
    return [];
  }
}
function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}
function loadTodos() {
  try {
    return JSON.parse(fs.readFileSync(TODOS_FILE, "utf8"));
  } catch (e) {
    return [];
  }
}
function saveTodos(todos) {
  fs.writeFileSync(TODOS_FILE, JSON.stringify(todos, null, 2));
}

// Serve frontend files from /public
app.use(express.static(path.join(__dirname, "public")));

// Middlewares
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

app.use(session({
  secret: "replace_this_with_a_real_secret_for_prod",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true }
}));

// --- Auth Routes ---

// Register
app.post("/register", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ message: "Required fields missing" });

  const users = loadUsers();
  if (users.find(u => u.username === username)) {
    return res.status(400).json({ message: "User already exists" });
  }

  const hashed = bcrypt.hashSync(password, 10);
  users.push({ username, password: hashed });
  saveUsers(users);

  req.session.username = username;
  res.json({ message: "Registered", username });
});

// Login
app.post("/login", (req, res) => {
  const { username, password } = req.body;
  const users = loadUsers();
  const user = users.find(u => u.username === username);
  if (!user) return res.status(401).json({ message: "Invalid credentials" });

  const ok = bcrypt.compareSync(password, user.password);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });

  req.session.username = username;
  res.json({ message: "Login successful", username });
});

// Logout
app.post("/logout", (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ message: "Logout failed" });
    res.json({ message: "Logged out" });
  });
});

// Middleware to require login
function requireAuth(req, res, next) {
  if (!req.session || !req.session.username) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

// --- Todo Routes (user-specific) ---

// Get current user info (if logged)
app.get("/me", (req, res) => {
  if (req.session && req.session.username) {
    return res.json({ loggedIn: true, username: req.session.username });
  }
  res.json({ loggedIn: false });
});

// Get user's todos with optional filters (category, status)
app.get("/todos", requireAuth, (req, res) => {
  const username = req.session.username;
  let todos = loadTodos().filter(t => t.username === username);

  // Filtering query params
  const { category, status, q } = req.query;
  if (category && category !== "All") todos = todos.filter(t => t.category === category);
  if (status === "completed") todos = todos.filter(t => t.completed === true);
  if (status === "pending") todos = todos.filter(t => t.completed === false);
  if (q) todos = todos.filter(t => t.task.toLowerCase().includes(q.toLowerCase()));

  res.json(todos);
});

// Add a todo
app.post("/todos", requireAuth, (req, res) => {
  const username = req.session.username;
  const { task, category = "General", dueDate = "", priority = "Low" } = req.body;

  if (!task || task.trim() === "") {
    return res.status(400).json({ message: "Task cannot be empty" });
  }

  const todos = loadTodos();
  const newTodo = {
    id: uuidv4(),
    username,
    task: task.trim(),
    completed: false,
    category,
    dueDate,    // ISO date string or empty
    priority    // Low / Medium / High
  };

  todos.push(newTodo);
  saveTodos(todos);
  res.json({ message: "Todo added", todo: newTodo });
});

// Toggle completed
app.put("/todos/:id/toggle", requireAuth, (req, res) => {
  const username = req.session.username;
  const id = req.params.id;
  const todos = loadTodos();
  const todo = todos.find(t => t.id === id && t.username === username);
  if (!todo) return res.status(404).json({ message: "Todo not found" });

  todo.completed = !todo.completed;
  saveTodos(todos);
  res.json({ message: "Todo updated", todo });
});

// Update todo (edit task, category, dueDate, priority)
app.put("/todos/:id", requireAuth, (req, res) => {
  const username = req.session.username;
  const id = req.params.id;
  const { task, category, dueDate, priority } = req.body;

  const todos = loadTodos();
  const todo = todos.find(t => t.id === id && t.username === username);
  if (!todo) return res.status(404).json({ message: "Todo not found" });

  if (task !== undefined) todo.task = task;
  if (category !== undefined) todo.category = category;
  if (dueDate !== undefined) todo.dueDate = dueDate;
  if (priority !== undefined) todo.priority = priority;

  saveTodos(todos);
  res.json({ message: "Todo updated", todo });
});

// Delete todo
app.delete("/todos/:id", requireAuth, (req, res) => {
  const username = req.session.username;
  const id = req.params.id;

  let todos = loadTodos();
  const before = todos.length;
  todos = todos.filter(t => !(t.id === id && t.username === username));
  saveTodos(todos);

  if (todos.length === before) return res.status(404).json({ message: "Todo not found" });
  res.json({ message: "Todo deleted" });
});

// Serve homepage (index.html in /public)
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public/index.html"));
});

// Start server
app.listen(PORT, () => {
  console.log(`App running on http://localhost:${PORT}`);
});
