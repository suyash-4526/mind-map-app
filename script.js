// Firebase SDKs
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Global variables for Firebase with fallbacks for local development
let app, db, auth, userId;
// When running in the Canvas environment, __app_id, __firebase_config, and __initial_auth_token
// will be defined. For local development, we provide default/empty values.
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// **********************************************************************************
// *** IMPORTANT: YOUR FIREBASE CONFIGURATION GOES HERE FOR LOCAL DEVELOPMENT ***
// *** Replace the placeholder object below with your actual Firebase config. ***
// **********************************************************************************
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {
  // Your actual values from Firebase Console have been inserted below:
  apiKey: "AIzaSyDN2K3uMJseot0nj6GcxnrtMev48ZrU8VU",
  authDomain: "am-mindmap.firebaseapp.com",
  projectId: "am-mindmap",
  storageBucket: "am-mindmap.firebasestorage.app",
  messagingSenderId: "109871650329",
  appId: "1:109871650329:web:0b0e85330555189286bc88",
  measurementId: "G-VJQ67PDSN4" // This one is optional
};
// **********************************************************************************
// *** END OF FIREBASE CONFIGURATION SECTION ***
// **********************************************************************************

const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Initialize Firebase and set up authentication
async function initializeFirebase() {
    try {
        // Initialize Firebase app only if firebaseConfig is not empty
        // The check for Object.keys(firebaseConfig).length > 0 ensures it's not the empty fallback {}
        if (Object.keys(firebaseConfig).length > 0 && firebaseConfig.apiKey !== "YOUR_API_KEY") { // Also check if default placeholder is replaced
            app = initializeApp(firebaseConfig);
            db = getFirestore(app);
            auth = getAuth(app);

            // Sign in anonymously or with custom token
            if (initialAuthToken) {
                await signInWithCustomToken(auth, initialAuthToken);
            } else {
                await signInAnonymously(auth);
            }

            // Listen for auth state changes
            onAuthStateChanged(auth, (user) => {
                if (user) {
                    userId = user.uid;
                    document.getElementById('user-id-display').textContent = `User ID: ${userId}`;
                    setupMindMapListener();
                    console.log("Firebase initialized and user signed in:", userId);
                } else {
                    userId = null;
                    document.getElementById('user-id-display').textContent = 'User ID: Not authenticated (running locally without full auth)';
                    console.log("No user signed in (running locally without full auth).");
                }
            });
        } else {
            document.getElementById('user-id-display').textContent = 'Firebase not configured. Running in local-only mode.';
            console.warn("Firebase configuration not found or placeholder values used. Running in local-only mode (save/load won't work).");
            // If Firebase is not configured or placeholder values are used, prevent save/load operations
            window.saveMindMap = () => createAlertModal("Firebase not configured. Cannot save mind map.");
            window.loadMindMap = () => createAlertModal("Firebase not configured. Cannot load mind map.");
        }
    } catch (error) {
        console.error("Error initializing Firebase:", error);
        document.getElementById('user-id-display').textContent = `Error: ${error.message}`;
    }
}

// --- Mind Map Application Logic ---
let nodes = [];
let connections = [];
let selectedNode = null;
let connectingNode = null; // For drawing connections
let offsetX, offsetY; // For dragging
let currentZoom = 1;

const mindMapContainer = document.getElementById('mind-map-container');
const svgCanvas = document.getElementById('svg-canvas');

// Function to create a unique ID for nodes
function generateUniqueId() {
    return '_' + Math.random().toString(36).substr(2, 9);
}

// Function to render a single node
function renderNode(node) {
    const nodeElement = document.getElementById(`node-${node.id}`);
    if (nodeElement) {
        // Update existing node
        nodeElement.style.left = `${node.x}px`;
        nodeElement.style.top = `${node.y}px`;
        nodeElement.querySelector('span').textContent = node.text;
        nodeElement.style.backgroundColor = node.color; // Update color
    } else {
        // Create new node element
        const newNodeElement = document.createElement('div');
        newNodeElement.id = `node-${node.id}`;
        newNodeElement.className = `mind-map-node absolute rounded-lg shadow-md p-4 cursor-grab transition-all duration-100 ease-in-out transform hover:scale-105 group border-2 border-transparent hover:border-blue-500`;
        newNodeElement.style.left = `${node.x}px`;
        newNodeElement.style.top = `${node.y}px`;
        newNodeElement.style.backgroundColor = node.color; // Set color

        newNodeElement.innerHTML = `
            <span class="text-white font-semibold text-lg max-w-[150px] overflow-hidden text-ellipsis whitespace-nowrap">${node.text}</span>
            <button class="node-edit-btn absolute top-1 right-1 text-white opacity-0 group-hover:opacity-100 transition-opacity p-1 bg-gray-700 hover:bg-gray-600 rounded-full text-xs" title="Edit">&#9998;</button>
            <button class="node-connect-btn absolute bottom-1 left-1 text-white opacity-0 group-hover:opacity-100 transition-opacity p-1 bg-gray-700 hover:bg-gray-600 rounded-full text-xs" title="Connect">&#10138;</button>
            <button class="node-delete-btn absolute bottom-1 right-1 text-white opacity-0 group-hover:opacity-100 transition-opacity p-1 bg-gray-700 hover:bg-gray-600 rounded-full text-xs" title="Delete">&#10006;</button>
        `;
        mindMapContainer.appendChild(newNodeElement);

        // Add event listeners for the new node
        addNodeEventListeners(newNodeElement, node.id);
    }
}

// Function to add event listeners to a node
function addNodeEventListeners(element, nodeId) {
    element.addEventListener('mousedown', (e) => startDrag(e, nodeId));
    element.querySelector('.node-edit-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        editNodeText(nodeId);
    });
    element.querySelector('.node-connect-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        startConnecting(nodeId);
    });
    element.querySelector('.node-delete-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteNode(nodeId);
    });
}

// Function to render all nodes
function renderAllNodes() {
    // Remove nodes that are no longer in the data
    const existingNodeIds = new Set(nodes.map(n => `node-${n.id}`));
    Array.from(mindMapContainer.children).forEach(child => {
        if (child.id.startsWith('node-') && !existingNodeIds.has(child.id)) {
            mindMapContainer.removeChild(child);
        }
    });
    // Render/update all current nodes
    nodes.forEach(renderNode);
}

// Function to render connections
function renderConnections() {
    svgCanvas.innerHTML = ''; // Clear existing lines
    connections.forEach(conn => {
        const startNode = nodes.find(n => n.id === conn.from);
        const endNode = nodes.find(n => n.id === conn.to);

        if (startNode && endNode) {
            const startEl = document.getElementById(`node-${startNode.id}`);
            const endEl = document.getElementById(`node-${endNode.id}`);

            if (startEl && endEl) {
                const startRect = startEl.getBoundingClientRect();
                const endRect = endEl.getBoundingClientRect();
                const containerRect = mindMapContainer.getBoundingClientRect();

                const x1 = (startRect.left + startRect.width / 2 - containerRect.left) / currentZoom;
                const y1 = (startRect.top + startRect.height / 2 - containerRect.top) / currentZoom;
                const x2 = (endRect.left + endRect.width / 2 - containerRect.left) / currentZoom;
                const y2 = (endRect.top + endRect.height / 2 - containerRect.top) / currentZoom;

                const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                line.setAttribute('x1', x1);
                line.setAttribute('y1', y1);
                line.setAttribute('x2', x2);
                line.setAttribute('y2', y2);
                line.setAttribute('stroke', '#6b7280'); // Gray-500
                line.setAttribute('stroke-width', '2');
                line.setAttribute('marker-end', 'url(#arrowhead)');
                svgCanvas.appendChild(line);
            }
        }
    });
}

// Add SVG arrowhead definition
function addArrowheadToSvg() {
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    marker.setAttribute('id', 'arrowhead');
    marker.setAttribute('markerWidth', '10');
    marker.setAttribute('markerHeight', '7');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '3.5');
    marker.setAttribute('orient', 'auto');
    const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    polygon.setAttribute('points', '0 0, 10 3.5, 0 7');
    polygon.setAttribute('fill', '#6b7280'); // Gray-500
    marker.appendChild(polygon);
    defs.appendChild(marker);
    svgCanvas.appendChild(defs);
}

// --- Dragging Logic ---
function startDrag(e, nodeId) {
    if (e.button !== 0) return; // Only left click
    e.preventDefault();
    selectedNode = nodes.find(n => n.id === nodeId);
    if (!selectedNode) return;

    const nodeElement = document.getElementById(`node-${selectedNode.id}`);
    offsetX = e.clientX - nodeElement.getBoundingClientRect().left;
    offsetY = e.clientY - nodeElement.getBoundingClientRect().top;

    mindMapContainer.classList.add('grabbing');
    nodeElement.classList.add('dragging');
    document.addEventListener('mousemove', dragNode);
    document.addEventListener('mouseup', stopDrag);
}

function dragNode(e) {
    if (!selectedNode) return;

    const containerRect = mindMapContainer.getBoundingClientRect();
    let newX = (e.clientX - containerRect.left - offsetX) / currentZoom;
    let newY = (e.clientY - containerRect.top - offsetY) / currentZoom;

    selectedNode.x = newX;
    selectedNode.y = newY;

    renderNode(selectedNode); // Update node position
    renderConnections(); // Redraw connections
}

function stopDrag() {
    if (selectedNode) {
        document.getElementById(`node-${selectedNode.id}`).classList.remove('dragging');
    }
    mindMapContainer.classList.remove('grabbing');
    selectedNode = null;
    document.removeEventListener('mousemove', dragNode);
    document.removeEventListener('mouseup', stopDrag);
    saveMindMap(); // Save changes after dragging
}

// --- Node Operations ---
window.addNode = function() {
    const newNodeText = prompt("Enter text for the new node:", "New Idea");
    if (newNodeText === null) return; // User cancelled

    // Calculate random position within container, adjusted for zoom
    const randomX = Math.random() * (mindMapContainer.offsetWidth / currentZoom - 200);
    const randomY = Math.random() * (mindMapContainer.offsetHeight / currentZoom - 100);

    // Choose a random pastel color
    const pastelColors = [
        '#a7f3d0', // Emerald-200
        '#bae6fd', // Sky-200
        '#fbcfe8', // Pink-200
        '#fde68a', // Amber-200
        '#c4b5fd', // Violet-200
        '#bfdbfe', // Blue-200
        '#a5f3fc', // Cyan-200
        '#fed7aa', // Orange-200',
    ];
    const randomColor = pastelColors[Math.floor(Math.random() * pastelColors.length)];

    const newNode = {
        id: generateUniqueId(),
        text: newNodeText,
        x: randomX,
        y: randomY,
        color: randomColor // Assign color
    };
    nodes.push(newNode);
    renderNode(newNode);
    saveMindMap();
}

function editNodeText(nodeId) {
    const nodeToEdit = nodes.find(n => n.id === nodeId);
    if (!nodeToEdit) return;

    const newText = prompt("Edit node text:", nodeToEdit.text);
    if (newText !== null && newText.trim() !== '') {
        nodeToEdit.text = newText;
        renderNode(nodeToEdit); // Update display
        saveMindMap();
    }
}

function deleteNode(nodeId) {
    // Custom modal instead of alert/confirm
    const confirmDelete = createConfirmationModal("Are you sure you want to delete this node and its connections?");
    confirmDelete.then(result => {
        if (result) {
            nodes = nodes.filter(n => n.id !== nodeId);
            connections = connections.filter(c => c.from !== nodeId && c.to !== nodeId);
            document.getElementById(`node-${nodeId}`).remove();
            renderConnections();
            saveMindMap();
        }
    });
}

// Function to create a custom confirmation modal
function createConfirmationModal(message) {
    return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.className = 'fixed inset-0 bg-gray-600 bg-opacity-75 flex items-center justify-center z-[9999]';
        modal.innerHTML = `
            <div class="bg-white p-6 rounded-lg shadow-xl max-w-sm w-full mx-4">
                <p class="text-gray-800 text-lg mb-4">${message}</p>
                <div class="flex justify-end space-x-3">
                    <button id="confirm-cancel" class="px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors">Cancel</button>
                    <button id="confirm-ok" class="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors">Confirm</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById('confirm-ok').addEventListener('click', () => {
            document.body.removeChild(modal);
            resolve(true);
        });

        document.getElementById('confirm-cancel').addEventListener('click', () => {
            document.body.removeChild(modal);
            resolve(false);
        });
    });
}

// Function to create a custom alert modal
function createAlertModal(message) {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 bg-gray-600 bg-opacity-75 flex items-center justify-center z-[9999]';
    modal.innerHTML = `
        <div class="bg-white p-6 rounded-lg shadow-xl max-w-sm w-full mx-4">
            <p class="text-gray-800 text-lg mb-4">${message}</p>
            <div class="flex justify-end">
                <button id="alert-ok" class="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors">OK</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('alert-ok').addEventListener('click', () => {
        document.body.removeChild(modal);
    });
}


// --- Connection Logic ---
function startConnecting(nodeId) {
    if (connectingNode === nodeId) {
        // User clicked "Connect" on the same node twice, cancel connection mode
        connectingNode = null;
        document.querySelectorAll('.mind-map-node').forEach(el => el.classList.remove('connecting-mode'));
        createAlertModal("Connection mode cancelled.");
        return;
    }

    if (connectingNode) {
        // Second click, complete connection
        addConnection(connectingNode, nodeId);
        connectingNode = null; // Reset
        document.querySelectorAll('.mind-map-node').forEach(el => el.classList.remove('connecting-mode'));
    } else {
        // First click, set connectingNode and highlight nodes
        connectingNode = nodeId;
        document.querySelectorAll('.mind-map-node').forEach(el => {
            if (el.id !== `node-${nodeId}`) {
                el.classList.add('connecting-mode');
            }
        });
        createAlertModal("Click on another node to create a connection.");
    }
}

function addConnection(fromNodeId, toNodeId) {
    // Prevent self-connection and duplicate connections
    if (fromNodeId === toNodeId || connections.some(c => (c.from === fromNodeId && c.to === toNodeId) || (c.from === toNodeId && c.to === fromNodeId))) {
        createAlertModal("Cannot connect to itself or create duplicate connections.");
        return;
    }
    connections.push({ from: fromNodeId, to: toNodeId });
    renderConnections();
    saveMindMap();
}

// --- Zoom functionality ---
window.zoomIn = function() {
    currentZoom += 0.1;
    applyZoom();
}

window.zoomOut = function() {
    currentZoom = Math.max(0.5, currentZoom - 0.1); // Prevent too much zoom out
    applyZoom();
}

function applyZoom() {
    mindMapContainer.style.transform = `scale(${currentZoom})`;
    mindMapContainer.style.transformOrigin = '0 0'; // Zoom from top-left
    // Re-render connections to adjust positions based on new zoom
    renderConnections();
}


// --- Firebase Integration ---
// Helper to get the document reference for the current user's mind map
const userDocRef = () => {
    // Public data path: /artifacts/{appId}/public/data/mindMaps/{userId}
    // Ensure db and userId are defined before attempting to create the doc ref
    if (!db || !userId) {
        console.warn("Firestore instance or userId is not available for doc reference.");
        return null;
    }
    return doc(db, 'artifacts', appId, 'public', 'data', 'mindMaps', userId);
};

window.saveMindMap = async function() {
    if (!userId || !db || Object.keys(firebaseConfig).length === 0 || firebaseConfig.apiKey === "YOUR_API_KEY") {
        console.warn("User not authenticated or Firebase not configured. Cannot save mind map.");
        createAlertModal("Cannot save mind map: User not authenticated or Firebase not configured. Please add your Firebase config.");
        return;
    }
    try {
        const mindMapData = {
            nodes: JSON.stringify(nodes), // Stringify complex array for Firestore compatibility
            connections: JSON.stringify(connections) // Stringify complex array for Firestore compatibility
        };
        const docRef = userDocRef();
        if (docRef) {
            await setDoc(docRef, mindMapData);
            console.log("Mind map saved successfully!");
            createAlertModal("Mind map saved successfully!");
        }
    } catch (error) {
        console.error("Error saving mind map:", error);
        createAlertModal(`Error saving mind map: ${error.message}`);
    }
}

window.loadMindMap = async function() {
    if (!userId || !db || Object.keys(firebaseConfig).length === 0 || firebaseConfig.apiKey === "YOUR_API_KEY") {
        console.warn("User not authenticated or Firebase not configured. Cannot load mind map.");
        createAlertModal("Cannot load mind map: User not authenticated or Firebase not configured. Please add your Firebase config.");
        return;
    }
    try {
        const docRef = userDocRef();
        if (docRef) {
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                const data = docSnap.data();
                nodes = JSON.parse(data.nodes || '[]');
                connections = JSON.parse(data.connections || '[]');
                renderAllNodes();
                renderConnections();
                console.log("Mind map loaded successfully!");
                createAlertModal("Mind map loaded successfully!");
            } else {
                console.log("No saved mind map found for this user. Starting fresh.");
                nodes = [];
                connections = [];
                renderAllNodes();
                renderConnections();
                createAlertModal("No saved mind map found for this user. Starting fresh.");
            }
        }
    } catch (error) {
        console.error("Error loading mind map:", error);
        createAlertModal(`Error loading mind map: ${error.message}`);
    }
}

function setupMindMapListener() {
    if (!userId || !db || Object.keys(firebaseConfig).length === 0 || firebaseConfig.apiKey === "YOUR_API_KEY") {
        console.warn("Firebase not ready or not configured for snapshot listener. Skipping listener setup.");
        return;
    }
    const docRef = userDocRef();
    if (docRef) {
        // Listen for real-time updates to the mind map
        onSnapshot(docRef, (doc) => {
            if (doc.exists()) {
                const data = doc.data();
                const newNodes = JSON.parse(data.nodes || '[]');
                const newConnections = JSON.parse(data.connections || '[]');

                // Check if there are actual changes before re-rendering everything
                if (JSON.stringify(nodes) !== JSON.stringify(newNodes) ||
                    JSON.stringify(connections) !== JSON.stringify(newConnections)) {
                    console.log("Mind map data updated in real-time.");
                    nodes = newNodes;
                    connections = newConnections;
                    renderAllNodes();
                    renderConnections();
                }
            } else {
                console.log("Mind map document does not exist, initializing empty.");
                nodes = [];
                connections = [];
                renderAllNodes();
                renderConnections();
            }
        }, (error) => {
            console.error("Error listening to mind map changes:", error);
        });
    }
}


// --- Initial setup on window load ---
window.onload = function() {
    initializeFirebase();
    addArrowheadToSvg(); // Add arrowhead definition once
};

