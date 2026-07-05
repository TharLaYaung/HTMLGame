const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const gameOverScreen = document.getElementById('gameOverScreen');
const finalScoreElement = document.getElementById('finalScore');
const restartBtn = document.getElementById('restartBtn');

// Multiplayer UI
const lobbyScreen = document.getElementById('lobbyScreen');
const hostBtn = document.getElementById('hostBtn');
const joinBtn = document.getElementById('joinBtn');
const joinIdInput = document.getElementById('joinIdInput');
const hostIdDisplay = document.getElementById('hostIdDisplay');
const hostIdText = document.getElementById('hostIdText');
const hostStatus = document.getElementById('hostStatus');
const joinStatus = document.getElementById('joinStatus');
const startMatchBtn = document.getElementById('startMatchBtn');
const playerCountDisplay = document.getElementById('playerCount');

// Network State
let peer = null;
let conn = null; // Used by Client to talk to Host
let clients = []; // Used by Host to talk to Clients
let isHost = false;
let gameStarted = false;
let myPlayerIndex = 0; // 0=Host, 1=P2, 2=P3, 3=P4
let clientKeysArray = [
    {ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, Space: false}, // 0 (Host, unused here)
    {ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, Space: false}, // 1
    {ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, Space: false}, // 2
    {ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, Space: false}  // 3
];

// Game Constants
const TILE_SIZE = 64;
const COLS = Math.floor(canvas.width / TILE_SIZE); // 15
const ROWS = Math.floor(canvas.height / TILE_SIZE); // 13
const EMPTY = 0;
const WALL = 1;
const SOFT_WALL = 2;

// Items
const ITEM_BOMB = 0;
const ITEM_RANGE = 1;
const ITEM_SPEED = 2;

// Colors
const COLORS = {
    bg: '#0a0a12',
    wall: '#00ffff', // Neon Cyan
    softWall: '#ff00ff', // Neon Magenta
    player1: '#00ff00', // Neon Green (Host)
    player2: '#ff00ff', // Neon Pink
    player3: '#ffaa00', // Neon Orange
    player4: '#00aaff', // Neon Blue
    bomb: '#ffff00',
    explosion: '#ff5500'
};

const PLAYER_COLORS = [COLORS.player1, COLORS.player2, COLORS.player3, COLORS.player4];

// Game State
let grid = [];
let players = [];
let bombs = [];
let explosions = [];
let items = [];
let particles = [];
let scorePopups = [];
let screenShake = 0;
let lastTime = 0;
let isGameOver = false;
let winnerText = "";

// Local Keys
const keys = {
    ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false,
    w: false, s: false, a: false, d: false, Space: false
};

function getNormalizedKeys() {
    return {
        ArrowUp: keys.ArrowUp || keys.w,
        ArrowDown: keys.ArrowDown || keys.s,
        ArrowLeft: keys.ArrowLeft || keys.a,
        ArrowRight: keys.ArrowRight || keys.d,
        Space: keys.Space
    };
}

window.addEventListener('keydown', (e) => {
    if (keys.hasOwnProperty(e.key)) keys[e.key] = true;
    if (e.key === ' ' || e.code === 'Space') keys.Space = true;
});

window.addEventListener('keyup', (e) => {
    if (keys.hasOwnProperty(e.key)) keys[e.key] = false;
    if (e.key === ' ' || e.code === 'Space') keys.Space = false;
});

// Utility to glow
function setGlow(color, blur) {
    ctx.shadowBlur = blur;
    ctx.shadowColor = color;
}
function clearGlow() {
    ctx.shadowBlur = 0;
}

// Particle Class
class Particle {
    constructor(x, y, color) {
        this.x = x; this.y = y; this.color = color;
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 150 + 50;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
        this.life = 0.5 + Math.random() * 0.5;
        this.maxLife = this.life;
        this.size = Math.random() * 6 + 2;
    }
    update(dt) {
        this.x += this.vx * dt; this.y += this.vy * dt;
        this.vx *= 0.9; this.vy *= 0.9;
        this.life -= dt;
    }
    draw(ctx) {
        if (this.life <= 0) return;
        ctx.globalAlpha = this.life / this.maxLife;
        ctx.fillStyle = this.color;
        setGlow(this.color, 10);
        ctx.beginPath(); ctx.arc(this.x, this.y, this.size, 0, Math.PI*2); ctx.fill();
        clearGlow();
        ctx.globalAlpha = 1;
    }
}

class Item {
    constructor(c, r, type) {
        this.c = c; this.r = r; this.type = type; this.pulse = 0;
        this.invulnerableTimer = 0.5;
    }
    update(dt) { 
        this.pulse += dt * 5; 
        if (this.invulnerableTimer > 0) this.invulnerableTimer -= dt;
    }
    draw() {
        const x = this.c * TILE_SIZE + TILE_SIZE / 2;
        const y = this.r * TILE_SIZE + TILE_SIZE / 2;
        ctx.beginPath();
        ctx.arc(x, y, 16 + Math.sin(this.pulse)*4, 0, Math.PI*2);
        if(this.type === ITEM_BOMB) ctx.fillStyle = '#ff00ff';
        else if(this.type === ITEM_RANGE) ctx.fillStyle = '#ff0000';
        else if(this.type === ITEM_SPEED) ctx.fillStyle = '#00ff00';
        setGlow(ctx.fillStyle, 15); ctx.fill(); clearGlow();
        
        ctx.fillStyle = '#fff'; ctx.font = 'bold 16px Orbitron';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        let t = '?';
        if(this.type === ITEM_BOMB) t = 'B';
        else if(this.type === ITEM_RANGE) t = 'R';
        else if(this.type === ITEM_SPEED) t = 'S';
        ctx.fillText(t, x, y);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
}

class ScorePopup {
    constructor(x, y, scoreText) {
        this.x = x; this.y = y; this.text = scoreText;
        this.life = 1.0; this.maxLife = 1.0; this.vy = -50;
    }
    update(dt) { this.y += this.vy * dt; this.life -= dt; }
    draw(ctx) {
        if (this.life <= 0) return;
        ctx.globalAlpha = this.life / this.maxLife;
        ctx.fillStyle = '#fff'; ctx.font = 'bold 20px Orbitron';
        ctx.textAlign = 'center';
        setGlow('#fff', 10); ctx.fillText(this.text, this.x, this.y); clearGlow();
        ctx.globalAlpha = 1; ctx.textAlign = 'left';
    }
}

function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) particles.push(new Particle(x, y, color));
}

function randomizeColors() {
    const getRandomHue = () => Math.floor(Math.random() * 360);
    const wallHue = getRandomHue();
    const softHue = (wallHue + 120 + Math.random() * 120) % 360;
    COLORS.wall = `hsl(${wallHue}, 100%, 50%)`;
    COLORS.softWall = `hsl(${softHue}, 100%, 50%)`;
    COLORS.bg = `hsl(${wallHue}, 30%, 5%)`;
}

function generateMap() {
    randomizeColors();
    grid = [];
    for (let r = 0; r < ROWS; r++) {
        let row = [];
        for (let c = 0; c < COLS; c++) {
            if (r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1) {
                row.push(WALL); // Outer border
            } else if (r % 2 === 0 && c % 2 === 0) {
                row.push(WALL); // Checkerboard pillars
            } else {
                // Clear all 4 corners for spawns
                const TL_SPAWN = (r<=2 && c<=2);
                const TR_SPAWN = (r<=2 && c>=COLS-3);
                const BL_SPAWN = (r>=ROWS-3 && c<=2);
                const BR_SPAWN = (r>=ROWS-3 && c>=COLS-3);
                
                if (TL_SPAWN || TR_SPAWN || BL_SPAWN || BR_SPAWN) {
                    row.push(EMPTY);
                } else {
                    let rand = Math.random();
                    if (rand < 0.70) row.push(SOFT_WALL);
                    else row.push(EMPTY);
                }
            }
        }
        grid.push(row);
    }
}

class Player {
    constructor(id, x, y, color) {
        this.id = id; // index in players array
        this.x = x;
        this.y = y;
        this.color = color;
        this.width = TILE_SIZE * 0.7;
        this.height = TILE_SIZE * 0.7;
        this.speed = 250;
        this.bombCapacity = 1;
        this.bombRange = 2;
        this.activeBombs = 0;
        this.isDead = false;
        this.prevSpace = false;
    }

    update(dt, inputKeys) {
        if (this.isDead || isGameOver) return;

        let dx = 0; let dy = 0;
        if (inputKeys.ArrowLeft) dx = -1; else if (inputKeys.ArrowRight) dx = 1;
        if (inputKeys.ArrowUp) dy = -1; else if (inputKeys.ArrowDown) dy = 1;

        if (dx !== 0 && dy !== 0) {
            const length = Math.sqrt(dx * dx + dy * dy);
            dx /= length; dy /= length;
        }

        const moveAmount = this.speed * dt;
        
        if (dx !== 0) {
            this.x += dx * moveAmount;
            if (this.checkCollision()) this.x -= dx * moveAmount;
        }

        if (dy !== 0) {
            this.y += dy * moveAmount;
            if (this.checkCollision()) this.y -= dy * moveAmount;
        }

        this.x = Math.max(TILE_SIZE, Math.min(this.x, (COLS - 1) * TILE_SIZE - this.width));
        this.y = Math.max(TILE_SIZE, Math.min(this.y, (ROWS - 1) * TILE_SIZE - this.height));

        // Bombs
        if (inputKeys.Space && !this.prevSpace) {
            this.plantBomb();
        }
        this.prevSpace = inputKeys.Space;
        
        // Item collection (Host only)
        if (isHost) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const iLeft = item.c * TILE_SIZE + TILE_SIZE * 0.2;
                const iRight = item.c * TILE_SIZE + TILE_SIZE * 0.8;
                const iTop = item.r * TILE_SIZE + TILE_SIZE * 0.2;
                const iBottom = item.r * TILE_SIZE + TILE_SIZE * 0.8;
                
                if (this.x < iRight && this.x + this.width > iLeft && this.y < iBottom && this.y + this.height > iTop) {
                    if (item.type === ITEM_BOMB) this.bombCapacity++;
                    else if (item.type === ITEM_RANGE) this.bombRange++;
                    else if (item.type === ITEM_SPEED) this.speed = Math.min(this.speed + 50, 450);
                    
                    scorePopups.push(new ScorePopup(item.c*TILE_SIZE+TILE_SIZE/2, item.r*TILE_SIZE+TILE_SIZE/2, "UP!"));
                    items.splice(i, 1);
                    i--;
                    
                    playPowerup();
                    clients.forEach(c => c.send({ type: 'sound', sound: 'powerup' }));
                }
            }
        }
    }

    checkCollision() {
        const left = this.x; const right = this.x + this.width;
        const top = this.y; const bottom = this.y + this.height;

        const c1 = Math.floor(left / TILE_SIZE); const c2 = Math.floor((right - 0.1) / TILE_SIZE);
        const r1 = Math.floor(top / TILE_SIZE); const r2 = Math.floor((bottom - 0.1) / TILE_SIZE);

        for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
                if (grid[r] && grid[r][c] && grid[r][c] !== EMPTY) return true;
                for (let b of bombs) {
                    if (b.isSolidTo(this)) {
                        const bLeft = b.c * TILE_SIZE; const bRight = bLeft + TILE_SIZE;
                        const bTop = b.r * TILE_SIZE; const bBottom = bTop + TILE_SIZE;
                        if (left < bRight && right > bLeft && top < bBottom && bottom > bTop) return true;
                    }
                }
            }
        }
        return false;
    }

    plantBomb() {
        if (this.activeBombs < this.bombCapacity) {
            const cx = this.x + this.width / 2; const cy = this.y + this.height / 2;
            const c = Math.floor(cx / TILE_SIZE); const r = Math.floor(cy / TILE_SIZE);

            if (!bombs.find(b => b.c === c && b.r === r)) {
                bombs.push(new Bomb(c, r, this.bombRange, this));
                this.activeBombs++;
                if (isHost) {
                    playBombDrop();
                    clients.forEach(client => client.send({ type: 'sound', sound: 'bomb_drop' }));
                }
            }
        }
    }

    draw() {
        if (this.isDead) return;
        ctx.fillStyle = this.color;
        setGlow(this.color, 15);
        ctx.fillRect(this.x, this.y, this.width, this.height);
        
        ctx.fillStyle = '#fff'; clearGlow();
        ctx.fillRect(this.x + this.width * 0.25, this.y + this.height * 0.25, this.width * 0.5, this.height * 0.5);
        
        // Show player indicator
        if (this.id === myPlayerIndex) {
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(this.x + this.width/2, this.y - 10, 5, 0, Math.PI*2);
            ctx.fill();
        }
    }

    die() {
        if(this.isDead) return;
        this.isDead = true;
        spawnParticles(this.x + this.width/2, this.y + this.height/2, this.color, 30);
        if (isHost) {
            playDie();
            clients.forEach(c => c.send({ type: 'sound', sound: 'die' }));
        }
        checkGameOver();
    }
}

class Bomb {
    constructor(c, r, range, owner) {
        this.c = c; this.r = r; this.range = range; this.owner = owner;
        this.timer = 2.5; this.pulse = 0;
        
        this.entitiesInitiallyTouching = new Set();
        players.forEach(p => { if(!p.isDead) this.entitiesInitiallyTouching.add(p); });
    }

    isSolidTo(entity) {
        if (this.entitiesInitiallyTouching.has(entity)) {
            const eLeft = entity.x; const eRight = entity.x + entity.width;
            const eTop = entity.y; const eBottom = entity.y + entity.height;
            const bLeft = this.c * TILE_SIZE; const bRight = bLeft + TILE_SIZE;
            const bTop = this.r * TILE_SIZE; const bBottom = bTop + TILE_SIZE;

            if (eLeft < bRight && eRight > bLeft && eTop < bBottom && eBottom > bTop) return false; 
            else this.entitiesInitiallyTouching.delete(entity);
        }
        return true;
    }

    update(dt) {
        this.timer -= dt; this.pulse += dt * 10;
        if (this.timer <= 0) this.explode();
    }

    explode() {
        screenShake = 15;
        if(this.owner) this.owner.activeBombs--;
        bombs = bombs.filter(b => b !== this);

        explosions.push(new Explosion(this.c, this.r));
        if (isHost) {
            playExplosion();
            clients.forEach(c => c.send({ type: 'sound', sound: 'explosion' }));
        }

        const dirs = [ {dc: 0, dr: -1}, {dc: 0, dr: 1}, {dc: -1, dr: 0}, {dc: 1, dr: 0} ];

        for (let dir of dirs) {
            for (let i = 1; i <= this.range; i++) {
                const nc = this.c + dir.dc * i; const nr = this.r + dir.dr * i;
                if (grid[nr][nc] === WALL) break;

                explosions.push(new Explosion(nc, nr));

                if (grid[nr][nc] === SOFT_WALL) {
                    grid[nr][nc] = EMPTY;
                    spawnParticles(nc * TILE_SIZE + TILE_SIZE/2, nr * TILE_SIZE + TILE_SIZE/2, COLORS.softWall, 15);
                    
                    if (Math.random() < 0.3) items.push(new Item(nc, nr, Math.floor(Math.random() * 3)));
                    
                    if (isHost) {
                        clients.forEach(c => c.send({ type: 'map_update', c: nc, r: nr, val: EMPTY }));
                        clients.forEach(c => c.send({ type: 'event', event: 'soft_wall_broken', x: nc * TILE_SIZE + TILE_SIZE/2, y: nr * TILE_SIZE + TILE_SIZE/2 }));
                    }
                    break;
                }
            }
        }
    }

    draw() {
        const x = this.c * TILE_SIZE + TILE_SIZE / 2;
        const y = this.r * TILE_SIZE + TILE_SIZE / 2;
        const radius = (TILE_SIZE * 0.35) + Math.sin(this.pulse) * 4;

        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.bomb; setGlow(COLORS.bomb, 20); ctx.fill(); clearGlow();
        
        ctx.fillStyle = '#fff'; ctx.beginPath();
        ctx.arc(x - radius*0.3, y - radius*0.3, radius*0.2, 0, Math.PI * 2); ctx.fill();
    }
}

class Explosion {
    constructor(c, r) { this.c = c; this.r = r; this.timer = 0.4; }
    update(dt) {
        this.timer -= dt;
        if (this.timer <= 0) explosions = explosions.filter(e => e !== this);

        const eLeft = this.c * TILE_SIZE + TILE_SIZE * 0.1; const eRight = eLeft + TILE_SIZE * 0.8;
        const eTop = this.r * TILE_SIZE + TILE_SIZE * 0.1; const eBottom = eTop + TILE_SIZE * 0.8;

        players.forEach(p => {
            if (!p || p.isDead) return;
            if (p.x < eRight && p.x + p.width > eLeft && p.y < eBottom && p.y + p.height > eTop) p.die();
        });
        
        bombs.forEach(b => { if (b.c === this.c && b.r === this.r) b.timer = 0; });
        
        for (let i = 0; i < items.length; i++) {
            if (items[i].c === this.c && items[i].r === this.r) {
                if (items[i].invulnerableTimer <= 0) {
                    items.splice(i, 1); i--;
                }
            }
        }
    }

    draw() {
        const x = this.c * TILE_SIZE; const y = this.r * TILE_SIZE;
        ctx.fillStyle = COLORS.explosion; setGlow(COLORS.explosion, 15);
        ctx.fillRect(x + 4, y + 4, TILE_SIZE - 8, TILE_SIZE - 8);
        ctx.fillStyle = '#ffffaa'; ctx.fillRect(x + 16, y + 16, TILE_SIZE - 32, TILE_SIZE - 32); clearGlow();
    }
}

function checkGameOver() {
    if(!isHost) return;
    
    // Count alive players
    const alivePlayers = players.filter(p => !p.isDead);
    
    if (alivePlayers.length <= 1) {
        isGameOver = true;
        let pDeadStatus = players.map(p => p.isDead);
        
        if (alivePlayers.length === 1) {
            winnerText = `PLAYER ${alivePlayers[0].id + 1} WINS!`;
        } else {
            winnerText = "DRAW!";
        }
        
        // Broadcast
        clients.forEach(c => c.send({type: 'game_over', pDeadStatus: pDeadStatus, text: winnerText}));
        showGameOver();
    }
}

function showGameOver() {
    gameOverScreen.classList.remove('hidden');
    gameOverScreen.querySelector('h1').innerText = winnerText;
    
    if(winnerText.includes(`PLAYER ${myPlayerIndex + 1}`)) {
        gameOverScreen.querySelector('h1').style.color = "#0f0";
    } else if (winnerText === "DRAW!") {
        gameOverScreen.querySelector('h1').style.color = "#fff";
    } else {
        gameOverScreen.querySelector('h1').style.color = "#f00";
    }
}

function drawMap() {
    ctx.fillStyle = COLORS.bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            const x = c * TILE_SIZE; const y = r * TILE_SIZE;
            if (grid[r][c] === WALL) {
                ctx.fillStyle = COLORS.wall; setGlow(COLORS.wall, 10);
                ctx.fillRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
                ctx.fillStyle = '#051111'; ctx.fillRect(x + 8, y + 8, TILE_SIZE - 16, TILE_SIZE - 16);
                clearGlow();
            } else if (grid[r][c] === SOFT_WALL) {
                ctx.fillStyle = COLORS.softWall; setGlow(COLORS.softWall, 15);
                ctx.fillRect(x + 4, y + 4, TILE_SIZE - 8, TILE_SIZE - 8);
                ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x + 8, y + 8, TILE_SIZE - 16, TILE_SIZE - 16);
                clearGlow();
            }
        }
    }
}

function updateHost(dt) {
    if (isGameOver) return;
    if (screenShake > 0) { screenShake -= dt * 60; if (screenShake < 0) screenShake = 0; }
    
    // Process input
    players.forEach((p, i) => {
        if(i === 0) p.update(dt, getNormalizedKeys()); // Host is P1
        else p.update(dt, clientKeysArray[i]);
    });
    
    bombs.forEach(b => b.update(dt));
    explosions.forEach(e => e.update(dt));
    items.forEach(i => i.update(dt));
    particles.forEach(p => p.update(dt));
    particles = particles.filter(p => p.life > 0);
    scorePopups.forEach(sp => sp.update(dt));
    scorePopups = scorePopups.filter(sp => sp.life > 0);

    // Broadcast state
    if (clients.length > 0) {
        let pState = players.map(p => ({
            x: p.x, y: p.y, isDead: p.isDead,
            bombCapacity: p.bombCapacity, bombRange: p.bombRange, speed: p.speed
        }));
        let bState = bombs.map(b => ({c: b.c, r: b.r, pulse: b.pulse}));
        let eState = explosions.map(e => ({c: e.c, r: e.r}));
        let iState = items.map(i => ({c: i.c, r: i.r, type: i.type, pulse: i.pulse}));
        
        let stateObj = { type: 'state', players: pState, bombs: bState, explosions: eState, items: iState };
        clients.forEach(c => c.send(stateObj));
    }
}

function updateClient(dt) {
    if (isGameOver) return;
    if (screenShake > 0) { screenShake -= dt * 60; if (screenShake < 0) screenShake = 0; }
    
    items.forEach(i => i.update(dt));
    particles.forEach(p => p.update(dt));
    particles = particles.filter(p => p.life > 0);
    scorePopups.forEach(sp => sp.update(dt));
    scorePopups = scorePopups.filter(sp => sp.life > 0);
    
    if (conn) {
        conn.send({ type: 'input', id: myPlayerIndex, keys: getNormalizedKeys() });
    }
}

function updateHUD() {
    players.forEach((p, i) => {
        document.getElementById(`p${i+1}-bombs`).innerText = p.bombCapacity;
        document.getElementById(`p${i+1}-range`).innerText = p.bombRange;
        document.getElementById(`p${i+1}-speed`).innerText = Math.round(p.speed);
        
        let statusEl = document.getElementById(`p${i+1}-status`);
        if (p.isDead) {
            statusEl.innerText = "DEAD";
            statusEl.style.color = "#ff0000";
        } else {
            statusEl.innerText = "ALIVE";
            statusEl.style.color = "#00ff00";
        }
    });
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    if (screenShake > 0) {
        ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
    }
    
    drawMap();
    items.forEach(i => i.draw());
    bombs.forEach(b => b.draw());
    explosions.forEach(e => e.draw());
    players.forEach(p => p.draw());
    particles.forEach(p => p.draw(ctx));
    scorePopups.forEach(sp => sp.draw(ctx));
    
    ctx.restore();
    updateHUD();
    
    // Draw Spectate UI if dead but game not over
    if (!isGameOver && players[myPlayerIndex] && players[myPlayerIndex].isDead) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle = '#f00'; ctx.font = 'bold 60px Orbitron'; ctx.textAlign = 'center';
        setGlow('#f00', 20); ctx.fillText("SPECTATING", canvas.width/2, canvas.height/2); clearGlow();
        ctx.textAlign = 'left';
    }
}

function hostGameLoop(time) {
    const dt = (time - lastTime) / 1000;
    lastTime = time;
    updateHost(Math.min(dt, 0.1));
    draw();
    if (!isGameOver) requestAnimationFrame(hostGameLoop);
}

function clientGameLoop(time) {
    const dt = (time - lastTime) / 1000;
    lastTime = time;
    updateClient(Math.min(dt, 0.1));
    draw();
    if (!isGameOver) requestAnimationFrame(clientGameLoop);
}

// MULTIPLAYER LOGIC
hostBtn.addEventListener('click', () => {
    hostBtn.innerText = "Creating...";
    peer = new Peer();
    peer.on('open', id => {
        myId = id;
        isHost = true;
        myPlayerIndex = 0; // Host is P1
        hostIdDisplay.classList.remove('hidden');
        hostIdText.innerText = id;
        hostStatus.classList.remove('hidden');
        hostBtn.classList.add('hidden');
        startMatchBtn.classList.remove('hidden');
    });

    peer.on('connection', connection => {
        // Only accept up to 3 clients
        if (clients.length >= 3) {
            connection.on('open', () => connection.send({type: 'error', msg: 'Room Full'}));
            return;
        }
        
        clients.push(connection);
        const assignedId = clients.length; // 1, 2, or 3
        playerCountDisplay.innerText = clients.length + 1;
        
        connection.on('open', () => {
            connection.send({type: 'id_assign', id: assignedId});
        });
        
        connection.on('data', data => {
            if(data.type === 'input') {
                clientKeysArray[data.id] = data.keys;
            }
        });
    });
});

startMatchBtn.addEventListener('click', () => {
    initGame();
});

joinBtn.addEventListener('click', () => {
    const targetId = joinIdInput.value.trim();
    if (!targetId) return;
    joinBtn.innerText = "Connecting...";

    peer = new Peer();
    peer.on('open', () => {
        isHost = false;
        conn = peer.connect(targetId);
        conn.on('open', () => {
            joinStatus.innerText = "Connected! Waiting for host...";
            joinStatus.classList.remove('hidden');
            joinBtn.classList.add('hidden');
            
            conn.on('data', data => {
                if(data.type === 'id_assign') {
                    myPlayerIndex = data.id;
                } else if(data.type === 'error') {
                    alert(data.msg);
                } else if(data.type === 'init') {
                    COLORS.wall = data.colors.wall;
                    COLORS.softWall = data.colors.softWall;
                    COLORS.bg = data.colors.bg;
                    grid = data.grid;
                    initClientGame(data.numPlayers);
                } else if (data.type === 'state') {
                    if(players.length === 0) return;
                    
                    data.players.forEach((pState, i) => {
                        players[i].x = pState.x; players[i].y = pState.y;
                        if (!players[i].isDead && pState.isDead) players[i].die();
                        players[i].bombCapacity = pState.bombCapacity;
                        players[i].bombRange = pState.bombRange;
                        players[i].speed = pState.speed;
                    });
                    
                    bombs = data.bombs.map(b => { let bb = new Bomb(b.c, b.r, 0, null); bb.pulse = b.pulse; return bb; });
                    explosions = data.explosions.map(e => new Explosion(e.c, e.r));
                    items = data.items.map(i => { let item = new Item(i.c, i.r, i.type); item.pulse = i.pulse; return item; });
                } else if (data.type === 'map_update') {
                    grid[data.r][data.c] = data.val;
                } else if (data.type === 'event') {
                    if (data.event === 'soft_wall_broken') {
                        spawnParticles(data.x, data.y, COLORS.softWall, 15);
                        scorePopups.push(new ScorePopup(data.x, data.y, "+10"));
                        screenShake = 15;
                    }
                } else if (data.type === 'sound') {
                    if (data.sound === 'bomb_drop') playBombDrop();
                    else if (data.sound === 'explosion') playExplosion();
                    else if (data.sound === 'powerup') playPowerup();
                    else if (data.sound === 'die') playDie();
                } else if (data.type === 'game_over') {
                    isGameOver = true;
                    winnerText = data.text;
                    data.pDeadStatus.forEach((isDead, i) => { players[i].isDead = isDead; });
                    showGameOver();
                }
            });
        });
    });
});

function initGame() {
    lobbyScreen.classList.add('hidden');
    generateMap();
    
    // Spawn points for up to 4 players
    const SPAWNS = [
        {c: 1, r: 1}, // P1 TL
        {c: COLS - 2, r: ROWS - 2}, // P2 BR
        {c: COLS - 2, r: 1}, // P3 TR
        {c: 1, r: ROWS - 2} // P4 BL
    ];
    
    players = [];
    let totalPlayers = clients.length + 1;
    for(let i=0; i<4; i++) {
        let card = document.getElementById(`hud-p${i+1}`);
        if(i < totalPlayers) {
            let spawn = SPAWNS[i];
            let p = new Player(i, spawn.c * TILE_SIZE + (TILE_SIZE - TILE_SIZE * 0.7) / 2, spawn.r * TILE_SIZE + (TILE_SIZE - TILE_SIZE * 0.7) / 2, PLAYER_COLORS[i]);
            players.push(p);
            card.classList.add('active');
        } else {
            card.classList.remove('active');
        }
    }
    
    bombs = []; explosions = []; items = []; particles = []; scorePopups = []; screenShake = 0;
    isGameOver = false; gameOverScreen.classList.add('hidden'); gameStarted = true;
    
    // Send init to all clients
    clients.forEach(c => {
        c.send({ type: 'init', grid: grid, colors: { wall: COLORS.wall, softWall: COLORS.softWall, bg: COLORS.bg }, numPlayers: totalPlayers });
    });

    lastTime = performance.now();
    startBGM();
    requestAnimationFrame(hostGameLoop);
}

function initClientGame(numPlayers) {
    lobbyScreen.classList.add('hidden');
    
    const SPAWNS = [
        {c: 1, r: 1}, {c: COLS - 2, r: ROWS - 2}, {c: COLS - 2, r: 1}, {c: 1, r: ROWS - 2}
    ];
    
    players = [];
    for(let i=0; i<4; i++) {
        let card = document.getElementById(`hud-p${i+1}`);
        if(i < numPlayers) {
            let spawn = SPAWNS[i];
            let p = new Player(i, spawn.c * TILE_SIZE + (TILE_SIZE - TILE_SIZE * 0.7) / 2, spawn.r * TILE_SIZE + (TILE_SIZE - TILE_SIZE * 0.7) / 2, PLAYER_COLORS[i]);
            players.push(p);
            card.classList.add('active');
        } else {
            card.classList.remove('active');
        }
    }
    
    bombs = []; explosions = []; items = []; particles = []; scorePopups = []; screenShake = 0;
    isGameOver = false; gameOverScreen.classList.add('hidden'); gameStarted = true;

    lastTime = performance.now();
    startBGM();
    requestAnimationFrame(clientGameLoop);
}

restartBtn.addEventListener('click', () => {
    if(isHost) {
        initGame();
    }
});
