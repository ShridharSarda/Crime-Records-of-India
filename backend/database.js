import mysql from 'mysql2';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import express from 'express';

const app = express();
app.use(express.json());

// Get the directory name of the current module
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from the .env file in the same directory
dotenv.config({ path: join(__dirname, '.env') });

// Debug: Log the environment variables


const pool = mysql.createPool({
    host: process.env.host_name || "localhost",
    user: process.env.username || "root",
    password: process.env.password || "root",
    database: process.env.database_name || "crime_database"
}).promise();


async function logTableView(tableName, userInfo) {
    try {
        const query = `
            INSERT INTO views_log (table_viewed, email, username) 
            VALUES (?, ?, ?)
        `;
        await pool.query(query, [
            tableName,
            userInfo?.email || null,
            userInfo?.username || null
        ]);
    } catch (error) {
        console.error('Error logging table view:', error);
    }
}

// Add these new endpoints for table management
app.post('/addTableRow/:tableName', async (req, res) => {
    try {
        const { tableName } = req.params;
        const rowData = req.body;
        
        // Create dynamic insert query
        const columns = Object.keys(rowData);
        const values = Object.values(rowData);
        const placeholders = values.map(() => '?').join(',');
        
        const query = `INSERT INTO ${tableName} (${columns.join(',')}) VALUES (${placeholders})`;
        
        const [result] = await pool.query(query, values);
        
        res.json({
            success: true,
            message: 'Row added successfully',
            newRowId: result.insertId
        });
    } catch (error) {
        console.error('Error adding row:', error);
        res.status(500).json({
            success: false,
            message: 'Error adding row',
            error: error.message
        });
    }
});

app.put('/updateTableRow/:tableName', async (req, res) => {
    try {
        const { tableName } = req.params;
        const { originalValues, newValues } = req.body;
        
        // Create WHERE clause using all original values
        const whereConditions = Object.entries(originalValues)
            .map(([key, value]) => `\`${key}\` = ?`)
            .join(' AND ');
        
        // Create SET clause for new values
        const setClause = Object.keys(newValues)
            .map(key => `\`${key}\` = ?`)
            .join(', ');
        
        // Create query with both clauses
        const query = `UPDATE \`${tableName}\` SET ${setClause} WHERE ${whereConditions}`;
        
        // Create values array combining new values and original values for WHERE clause
        const values = [
            ...Object.values(newValues),
            ...Object.values(originalValues)
        ];
        
        const [result] = await pool.query(query, values);
        
        if (result.affectedRows > 0) {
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

app.delete('/deleteTableRow/:tableName/:id', async (req, res) => {
    try {
        const { tableName, id } = req.params;
        await pool.query(`DELETE FROM ${tableName} WHERE id = ?`, [id]);
        
        res.json({
            success: true,
            message: 'Row deleted successfully'
        });
    } catch (error) {
        console.error('Error deleting row:', error);
        res.status(500).json({
            success: false,
            message: 'Error deleting row',
            error: error.message
        });
    }
});

app.get('/getTableStructure/:tableName', async (req, res) => {
    try {
        const { tableName } = req.params;
        const [columns] = await pool.query(`DESCRIBE ${tableName}`);
        
        res.json({
            success: true,
            columns: columns
        });
    } catch (error) {
        console.error('Error getting table structure:', error);
        res.status(500).json({
            success: false,
            message: 'Error getting table structure',
            error: error.message
        });
    }
});

// Add this function to handle table management
async function manageTable(tableName) {
    try {
        // Get table structure
        const structureResponse = await fetch(`http://localhost:3000/getTableStructure/${tableName}`);
        const structureData = await structureResponse.json();
        
        if (!structureData.success) {
            throw new Error('Failed to get table structure');
        }

        // Get table data
        const dataResponse = await fetch(`http://localhost:3000/getTableData/${tableName}`);
        const dataResult = await dataResponse.json();
        
        if (!dataResult.success) {
            throw new Error('Failed to get table data');
        }

        displayManagementView(tableName, structureData.columns, dataResult.data);
    } catch (error) {
        console.error('Error:', error);
        alert('Error loading table management view');
    }
}

function displayManagementView(tableName, columns, data) {
    const modal = $('#tableViewModal');
    modal.find('.modal-title').text(`Manage ${tableName}`);
    
    const table = document.getElementById('dataTable');
    
    // Add "Add New Row" button
    const addButton = `
        <button class="btn btn-success mb-3" onclick="showAddRowForm('${tableName}', ${JSON.stringify(columns)})">
            <i class="fas fa-plus"></i> Add New Row
        </button>
    `;
    
    // Create table header with column names
    const thead = table.querySelector('thead');
    thead.innerHTML = `
        <tr>
            ${columns.map(col => `<th>${col.Field}</th>`).join('')}
            <th>Actions</th>
        </tr>
    `;
    
    // Create table body with data and action buttons
    const tbody = table.querySelector('tbody');
    tbody.innerHTML = data.map(row => `
        <tr>
            ${columns.map(col => `<td>${row[col.Field] || ''}</td>`).join('')}
            <td>
                <button class="btn btn-sm btn-primary" onclick='editRow("${tableName}", ${JSON.stringify(row)})'>
                    <i class="fas fa-edit"></i>
                </button>
                <button class="btn btn-sm btn-danger" onclick='deleteRow("${tableName}", ${row.id})'>
                    <i class="fas fa-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');
    
    // Add the "Add New Row" button above the table
    table.parentElement.insertAdjacentHTML('beforebegin', addButton);
    
    modal.modal('show');
}

function showAddRowForm(tableName, columns) {
    const modal = $('#editTableModal');
    modal.find('.modal-title').text('Add New Row');
    
    const form = document.getElementById('editRecordForm');
    form.innerHTML = columns.map(col => `
        <div class="form-group">
            <label>${col.Field}</label>
            <input type="text" 
                   class="form-control" 
                   name="${col.Field}"
                   ${col.Key === 'PRI' ? 'readonly' : ''}
                   placeholder="Enter ${col.Field}">
        </div>
    `).join('');
    
    // Store the table name for the save function
    form.dataset.tableName = tableName;
    form.dataset.mode = 'add';
    
    modal.modal('show');
}

function editRow(tableName, rowData) {
    const modal = $('#editTableModal');
    modal.find('.modal-title').text('Edit Row');
    
    const form = document.getElementById('editRecordForm');
    form.innerHTML = Object.entries(rowData).map(([key, value]) => `
        <div class="form-group">
            <label>${key}</label>
            <input type="text" 
                   class="form-control" 
                   name="${key}" 
                   value="${value || ''}"
                   ${key === 'id' ? 'readonly' : ''}>
        </div>
    `).join('');
    
    // Store the table name and row ID for the save function
    form.dataset.tableName = tableName;
    form.dataset.rowId = rowData.id;
    form.dataset.mode = 'edit';
    
    modal.modal('show');
}

async function saveRecord() {
    const form = document.getElementById('editRecordForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    const tableName = form.dataset.tableName;
    const mode = form.dataset.mode;
    
    try {
        let response;
        if (mode === 'add') {
            response = await fetch(`http://localhost:3000/addTableRow/${tableName}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        } else {
            const rowId = form.dataset.rowId;
            response = await fetch(`http://localhost:3000/updateTableRow/${tableName}/${rowId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        }
        
        const result = await response.json();
        
        if (result.success) {
            $('#editTableModal').modal('hide');
            manageTable(tableName); // Refresh the table
            alert(mode === 'add' ? 'Record added successfully' : 'Record updated successfully');
        } else {
            throw new Error(result.message);
        }
    } catch (error) {
        console.error('Error:', error);
        alert('Error saving record');
    }
}


export { pool as default, logTableView };