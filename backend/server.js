import express from 'express';
import cors from 'cors';
import pool, { logTableView } from './database.js'; // Ensure this file exists and is correctly configured
import dotenv from 'dotenv';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: join(__dirname, '.env') });

// Verify environment variables are loaded
console.log('Environment variables:', {
    host: process.env.host_name || 'localhost',
    user: process.env.username || 'root',
    database: process.env.database_name || 'crime_database',
    hasPassword: !!(process.env.password || 'root')
});

const app = express();
app.use(cors()); // Enable CORS
app.use(express.json());

// Update the logAuditEntry function
async function logAuditEntry(action, tableName, username, changes) {
    try {
        const query = `
            INSERT INTO audit_log (user_type, username, action, table_name, changes_made) 
            VALUES (?, ?, ?, ?, ?)
        `;
        const adminUsername = username || 'system';
        const changesJson = JSON.stringify(changes);
        await pool.query(query, ['admin', adminUsername, action, tableName, changesJson]);
    } catch (error) {
        console.error('Error logging audit entry:', error);
    }
}

app.post('/addUser', async (req, res) => {
    const { username, password, email, full_name, department } = req.body;
    const query = 'INSERT INTO users (username, password, email, full_name, department) VALUES (?, ?, ?, ?, ?)';
    try {
        const [results] = await pool.query(query, [username, password, email, full_name, department]);
        res.status(201).json({ message: 'User added successfully', userId: results.insertId });
    } catch (error) {
        console.error('Error inserting user:', error);
        res.status(500).json({ message: error.message });
    }
});

app.post('/addAdmin', async (req, res) => {
    try {
        const { username, password,email, full_name, role } = req.body;
        const query = `
            INSERT INTO admins (username, password, email, full_name, role) 
            VALUES (?, ?, ?,?, ?)
        `;
        await pool.query(query, [username, password, email, full_name, role]);
        res.json({
            success: true,
            message: 'Admin added successfully'
        });
    } catch (error) {
        console.error('Error adding admin:', error);
        res.status(500).json({
            success: false,
            message: 'Error adding admin'
        });
    }
});

app.post('/loginUser', async (req, res) => {
    const { email, password } = req.body;
    try {
        const query = 'SELECT * FROM users WHERE email = ? AND password = ?';
        const [results] = await pool.query(query, [email, password]);
        
        if (results.length > 0) {
            // Send only necessary user data
            const userData = {
                id: results[0].id,
                email: results[0].email,
                username: results[0].username,
                department: results[0].department,
                full_name: results[0].full_name
            };
            
            res.json({ 
                success: true,
                message: 'User login successful', 
                user: userData
            });
        } else {
            res.status(401).json({ 
                success: false,
                message: 'Invalid email or password' 
            });
        }
    } catch (error) {
        console.error('Error during user login:', error);
        res.status(500).json({ 
            success: false,
            message: 'Internal server error' 
        });
    }
});

app.post('/loginAdmin', async (req, res) => {
    const { username, password } = req.body;
    const query = 'SELECT * FROM admins WHERE username = ? AND password = ?';
    try {
        const [results] = await pool.query(query, [username, password]);
        if (results.length > 0) {
            res.json({ 
                success: true,
                message: 'Admin login successful', 
                admin: results[0] 
            });
        } else {
            res.status(401).json({ 
                success: false,
                message: 'Invalid username or password' 
            });
        }
    } catch (error) {
        console.error('Error during admin login:', error);
        res.status(500).json({ 
            success: false,
            message: error.message 
        });
    }
});

app.get('/showTables', async (req, res) => {
    try {
        const [results] = await pool.query('SHOW TABLES');
        const excludedTables = ['admins', 'audit_log', 'views_log', 'users', 'response'];
        
        // Filter out the excluded tables
        const tables = results
            .map(row => Object.values(row)[0])
            .filter(tableName => !excludedTables.includes(tableName));
        
        res.json({ 
            success: true,
            tables: tables
        });
    } catch (error) {
        console.error('Error fetching tables:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching tables' 
        });
    }
});

app.get('/showAllTables', async (req, res) => {
    try {
        const [results] = await pool.query('SHOW TABLES');
        
        // Get all tables without filtering
        const tables = results.map(row => Object.values(row)[0]);
        
        res.json({ 
            success: true,
            tables: tables
        });
    } catch (error) {
        console.error('Error fetching all tables:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching tables' 
        });
    }
});

app.get('/getTableData/:tableName', async (req, res) => {
    try {
        const tableName = req.params.tableName;
        const userEmail = req.query.userEmail;
        const username = req.query.username;
        
        console.log(`Fetching data for table: ${tableName}`);
        
        // Log the table view
        await logTableView(tableName, { email: userEmail, username: username });
        
        // Use parameterized query to prevent SQL injection
        const [results] = await pool.query(`SELECT * FROM ??`, [tableName]);
        console.log(`Found ${results.length} rows`);
        
        // Get columns from the first row
        const columns = results.length > 0 ? Object.keys(results[0]) : [];
        
        res.json({ 
            success: true,
            data: results,
            columns: columns
        });
        
    } catch (error) {
        console.error('Error fetching table data:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching table data',
            error: error.message
        });
    }
});

app.get('/getTableGroups', async (req, res) => {
    try {
        const [results] = await pool.query(`
            SELECT 
                CASE 
                    WHEN table_name LIKE '%murder%' THEN 'Murder Related'
                    WHEN table_name LIKE '%custodial%' THEN 'Custodial Cases'
                    WHEN table_name LIKE '%theft%' THEN 'Theft Cases'
                    WHEN table_name LIKE '%rape%' THEN 'Sexual Offenses'
                    WHEN table_name LIKE '%police%' THEN 'Police Related'
                    ELSE 'Other Cases'
                END as category,
                GROUP_CONCAT(table_name) as tables
            FROM information_schema.tables 
            WHERE table_schema = DATABASE()
            AND table_name NOT IN ('admins', 'audit_log', 'views_log', 'users', 'response')
            GROUP BY category
        `);
        
        res.json({ 
            success: true,
            groups: results
        });
    } catch (error) {
        console.error('Error fetching table groups:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching table groups' 
        });
    }
});

app.get('/getColumnValues/:tableName/:columnName', async (req, res) => {
    try {
        const { tableName, columnName } = req.params;
        const query = `SELECT DISTINCT ${columnName} FROM ${tableName} ORDER BY ${columnName}`;
        const [results] = await pool.query(query);
        
        res.json({ 
            success: true,
            values: results.map(row => row[columnName])
        });
    } catch (error) {
        console.error('Error fetching column values:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching filter values' 
        });
    }
});

app.get('/getUserLastLogin', async (req, res) => {
    try {
        const { email } = req.query;
        const query = `
            SELECT view_timestamp 
            FROM views_log 
            WHERE email = ? 
            ORDER BY view_timestamp DESC 
            LIMIT 1
        `;
        const [results] = await pool.query(query, [email]);
        res.json({
            success: true,
            lastLogin: results[0]?.view_timestamp || null
        });
    } catch (error) {
        console.error('Error fetching last login:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching last login time'
        });
    }
});

app.get('/getUserActivity', async (req, res) => {
    try {
        const { email } = req.query;
        const query = `
            SELECT table_viewed, view_timestamp, username 
            FROM views_log 
            WHERE email = ? 
            ORDER BY view_timestamp DESC 
            LIMIT 100
        `;
        const [results] = await pool.query(query, [email]);
        res.json({
            success: true,
            activities: results
        });
    } catch (error) {
        console.error('Error fetching user activity:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching activity data'
        });
    }
});

app.get('/getAdminStats', async (req, res) => {
    try {
        // Get total users
        const [userResult] = await pool.query('SELECT COUNT(*) as count FROM users');
        
        // Get total views from views_log
        const [viewResult] = await pool.query('SELECT COUNT(*) as count FROM views_log');
        
        // Get active users in last 24 hours
        const [activeResult] = await pool.query(`
            SELECT COUNT(DISTINCT email) as count 
            FROM views_log 
            WHERE view_timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
        `);

        // Get recent users with their latest activity
        const [recentUsers] = await pool.query(`
            SELECT v.username, v.email, v.table_viewed, v.view_timestamp 
            FROM views_log v 
            INNER JOIN (
                SELECT email, MAX(view_timestamp) as latest_time 
                FROM views_log 
                GROUP BY email 
                ORDER BY latest_time DESC 
                LIMIT 3
            ) latest ON v.email = latest.email AND v.view_timestamp = latest.latest_time
        `);

        res.json({
            success: true,
            stats: {
                totalUsers: userResult[0].count,
                totalViews: viewResult[0].count,
                activeUsers: activeResult[0].count,
                recentUsers: recentUsers
            }
        });
    } catch (error) {
        console.error('Error fetching admin stats:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching statistics',
            error: error.message
        });
    }
});

// Add this endpoint to get admin activity
app.get('/getAdminActivity/:username', async (req, res) => {
    try {
        const { username } = req.params;
        const query = `
            SELECT action, table_name, timestamp 
            FROM audit_log 
            WHERE user_type = 'admin' AND username = ?
            ORDER BY timestamp DESC
        `;
        const [activities] = await pool.query(query, [username]);
        
        res.json({
            success: true,
            activities
        });
    } catch (error) {
        console.error('Error fetching admin activity:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching activity log'
        });
    }
});

// Update the updateTableRow endpoint
app.put('/updateTableRow/:tableName', async (req, res) => {
    try {
        const { tableName } = req.params;
        const { originalValues, newValues, adminUsername } = req.body;
        
        // Create an array to store changes
        const changes = [];
        for (const [key, newValue] of Object.entries(newValues)) {
            const oldValue = originalValues[key];
            if (newValue !== oldValue) {
                changes.push({
                    field: key,
                    from: oldValue,
                    to: newValue
                });
            }
        }
        
        // Rest of your existing update logic...
        const whereConditions = Object.entries(originalValues)
            .map(([key, value]) => `\`${key}\` = ?`)
            .join(' AND ');
        
        const setClause = Object.keys(newValues)
            .map(key => `\`${key}\` = ?`)
            .join(', ');
        
        const query = `UPDATE \`${tableName}\` SET ${setClause} WHERE ${whereConditions}`;
        const values = [...Object.values(newValues), ...Object.values(originalValues)];
        
        const [result] = await pool.query(query, values);
        
        if (result.affectedRows > 0) {
            // Log the audit entry with changes
            await logAuditEntry('UPDATE', tableName, adminUsername, changes);

            res.json({
                success: true,
                message: 'Record updated successfully'
            });
        } else {
            res.status(404).json({
                success: false,
                message: 'Record not found or no changes made'
            });
        }
    } catch (error) {
        console.error('Error updating row:', error);
        res.status(500).json({
            success: false,
            message: 'Error updating record',
            error: error.message
        });
    }
});

// Add this endpoint for handling feedback submissions
app.post('/submitResponse', async (req, res) => {
    try {
        const { email, name, message } = req.body;
        const query = `
            INSERT INTO response (email, name, message, created_at) 
            VALUES (?, ?, ?, NOW())
        `;
        const [result] = await pool.query(query, [email, name, message]);
        
        res.status(201).json({
            success: true,
            message: 'Thank you for your feedback!',
            responseId: result.insertId
        });
    } catch (error) {
        console.error('Error submitting response:', error);
        res.status(500).json({
            success: false,
            message: 'Error submitting feedback. Please try again later.'
        });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});