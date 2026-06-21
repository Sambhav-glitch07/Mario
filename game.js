// =============================================================================
// 1. ENGINE CONFIGURATION CONSTANTS
// =============================================================================
const SETTINGS = {
    TILE_SIZE: 32,
    WORLD_GRAVITY: 0.52,          // Slightly increased gravity for tighter auto-runner feel
    MAX_TERMINAL_VELOCITY: 12,
    AUTO_RUN_SPEED: 4.5,          // Mario's constant forward velocity lock
    INITIAL_JUMP_BURST: -10.0,
    SUSTAINED_JUMP_BOOST: -0.35,
    MAX_JUMP_HOLD_TIME: 15 
};

// =============================================================================
// 2. RETRO SOUND DESIGN UTILITY (WEB AUDIO API SYNTHESIZER)
// =============================================================================
const SoundFX = {
    audioCtx: null,
    init() {
        if (!this.audioCtx) {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
    },
    play(preset) {
        this.init();
        if (!this.audioCtx) return;
        
        let osc = this.audioCtx.createOscillator();
        let gainNode = this.audioCtx.createGain();
        osc.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);
        
        let now = this.audioCtx.currentTime;

        if (preset === 'jump') {
            osc.type = 'square';
            osc.frequency.setValueAtTime(140, now);
            osc.frequency.exponentialRampToValueAtTime(580, now + 0.16);
            gainNode.gain.setValueAtTime(0.08, now);
            gainNode.gain.linearRampToValueAtTime(0, now + 0.16);
            osc.start(now); osc.stop(now + 0.16);
        } else if (preset === 'coin') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(950, now);
            osc.frequency.setValueAtTime(1300, now + 0.07);
            gainNode.gain.setValueAtTime(0.12, now);
            gainNode.gain.linearRampToValueAtTime(0, now + 0.28);
            osc.start(now); osc.stop(now + 0.28);
        } else if (preset === 'stomp') {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(180, now);
            osc.frequency.linearRampToValueAtTime(30, now + 0.12);
            gainNode.gain.setValueAtTime(0.2, now);
            gainNode.gain.linearRampToValueAtTime(0, now + 0.12);
            osc.start(now); osc.stop(now + 0.12);
        } else if (preset === 'hit') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(120, now);
            osc.frequency.setValueAtTime(60, now + 0.1);
            gainNode.gain.setValueAtTime(0.15, now);
            gainNode.gain.linearRampToValueAtTime(0, now + 0.2);
            osc.start(now); osc.stop(now + 0.2);
        } else if (preset === 'powerup') {
            osc.type = 'square';
            let notes = [330, 392, 659, 523, 587, 784];
            notes.forEach((freq, idx) => {
                osc.frequency.setValueAtTime(freq, now + (idx * 0.05));
            });
            gainNode.gain.setValueAtTime(0.08, now);
            gainNode.gain.linearRampToValueAtTime(0, now + 0.35);
            osc.start(now); osc.stop(now + 0.35);
        }
    }
};

// =============================================================================
// 3. HARDWARE CAPABLE INTERFACING MANAGER (TOUCH + KEYBOARD PIPELINE)
// =============================================================================
const Controls = {
    registry: {},
    isScreenTapped: false,
    init() {
        // Keyboard Support
        window.addEventListener('keydown', e => {
            this.registry[e.code] = true;
            if (['Space', 'ArrowUp'].includes(e.code)) e.preventDefault();
        });
        window.addEventListener('keyup', e => {
            this.registry[e.code] = false;
        });

        // Universal Screen Tap/Click Support for Mobile & Mouse
        window.addEventListener('pointerdown', () => {
            this.isScreenTapped = true;
        });
        window.addEventListener('pointerup', () => {
            this.isScreenTapped = false;
        });
    },
    isJumping() { 
        return !!(this.registry['Space'] || this.registry['ArrowUp'] || this.registry['KeyW'] || this.isScreenTapped); 
    }
};

// =============================================================================
// 4. ENTITY OBJECT-ORIENTED ENGINE COMPONENT MODELS
// =============================================================================
class VectorEntity {
    constructor(x, y, w, h) {
        this.x = x; this.y = y;
        this.w = w; this.h = h;
        this.vx = 0; this.vy = 0;
        this.isGrounded = false;
        this.markedForDeadPool = false;
    }
    getAABB() {
        return { left: this.x, right: this.x + this.w, top: this.y, bottom: this.y + this.h };
    }
}

class Player extends VectorEntity {
    constructor(x, y) {
        super(x, y, 24, 38);
        this.score = 0; this.coins = 0; this.lives = 3;
        this.jumpHoldCounter = 0;
        this.facingDirection = 'right';
        this.invincibleWindowFrames = 0;
        this.activePowerState = 'NORMAL'; 
        this.animationTick = 0;
    }

    mutatePower(type) {
        this.activePowerState = type;
        SoundFX.play('powerup');
    }

    inflictDamage() {
        if (this.invincibleWindowFrames > 0) return;
        if (this.activePowerState !== 'NORMAL') {
            this.activePowerState = 'NORMAL';
            this.invincibleWindowFrames = 60; 
            SoundFX.play('hit');
            return;
        }
        this.lives--;
        SoundFX.play('hit');
        if (this.lives <= 0) {
            Engine.changeState('GAMEOVER_SCREEN');
        } else {
            this.resetPosToSafeZone();
        }
    }

    resetPosToSafeZone() {
        // Drop player dynamically back slightly behind camera perspective safely
        this.x = Math.max(100, Engine.cameraX + 60); 
        this.y = 100; this.vx = SETTINGS.AUTO_RUN_SPEED; this.vy = 0;
        this.invincibleWindowFrames = 90;
    }

    update(blocks, dynamics) {
        // --- MODIFIED FOR AUTO RUN ---
        // Mario now moves right automatically at all times
        let currentRunSpeed = SETTINGS.AUTO_RUN_SPEED;
        if (this.activePowerState === 'SPEEDY') currentRunSpeed *= 1.4;
        this.vx = currentRunSpeed;
        this.facingDirection = 'right';

        // Jump Mechanism Orchestration Vector Processing
        if (Controls.isJumping()) {
            if (this.isGrounded) {
                this.vy = SETTINGS.INITIAL_JUMP_BURST;
                this.isGrounded = false;
                this.jumpHoldCounter = 0;
                SoundFX.play('jump');
            } else if (this.jumpHoldCounter < SETTINGS.MAX_JUMP_HOLD_TIME) {
                this.vy += SETTINGS.SUSTAINED_JUMP_BOOST;
                this.jumpHoldCounter++;
            }
        } else {
            this.jumpHoldCounter = SETTINGS.MAX_JUMP_HOLD_TIME; 
        }

        // Apply World Environmental Gravity Drag Coefficients
        this.vy += SETTINGS.WORLD_GRAVITY;
        if (this.vy > SETTINGS.MAX_TERMINAL_VELOCITY) this.vy = SETTINGS.MAX_TERMINAL_VELOCITY;

        // Execute AABB Predictive Resolves Across Spatial Dividers
        this.x += this.vx;
        this.resolveMapCollisions(blocks, 'horizontal');
        
        this.y += this.vy;
        this.isGrounded = false;
        this.resolveMapCollisions(blocks, 'vertical');

        // Pit Void Boundary Elimination Check
        if (this.y > 480) this.inflictDamage();

        // Process Animation Clock Counters
        if (this.isGrounded) {
            this.animationTick += (this.vx * 0.05);
        } else {
            this.animationTick = 0;
        }

        if (this.invincibleWindowFrames > 0) this.invincibleWindowFrames--;

        // Directly flush data calculations out into HUD interface
        document.getElementById('val-score').innerText = String(this.score).padStart(6, '0');
        document.getElementById('val-coins').innerText = String(this.coins).padStart(2, '0');
        document.getElementById('val-lives').innerText = String(this.lives).padStart(2, '0');
        document.getElementById('val-power').innerText = this.activePowerState;
    }

    resolveMapCollisions(blocks, phase) {
        let mine = this.getAABB();
        for (let b of blocks) {
            if (b.isHidden && !b.revealedFromBelow) continue; 

            if (mine.left < b.x + b.w && mine.right > b.x && mine.top < b.y + b.h && mine.bottom > b.y) {
                if (phase === 'horizontal') {
                    if (b.type === 'goal') { Engine.changeState('WIN_SCREEN'); return; }
                    
                    // In auto-runner, running into a wall from the side stops forward velocity 
                    // or forces a crush penalty scenario depending on layout design.
                    if (this.vx > 0) this.x = b.x - this.w;
                    
                } else {
                    if (b.type === 'goal') { Engine.changeState('WIN_SCREEN'); return; }
                    if (this.vy > 0) { 
                        this.y = b.y - this.h;
                        this.vy = 0;
                        this.isGrounded = true;
                    } else if (this.vy < 0) { 
                        this.y = b.y + b.h;
                        this.vy = 0;
                        
                        if (b.type === 'breakable') {
                            b.markedForDeadPool = true;
                            SoundFX.play('stomp');
                            ParticleEmitter.burst(b.x + 16, b.y + 16, '#bc5100', 8);
                        } else if (b.type === 'hidden' && !b.revealedFromBelow) {
                            b.revealedFromBelow = true;
                            SoundFX.play('powerup');
                            let rType = Math.random() > 0.5 ? 'SPEEDY' : 'SHIELD';
                            Engine.activeLevel.dynamics.push(new PowerUp(b.x + 4, b.y - 24, rType));
                        }
                    }
                }
                mine = this.getAABB(); 
            }
        }
    }

    draw(ctx) {
        if (this.invincibleWindowFrames > 0 && Math.floor(this.invincibleWindowFrames / 4) % 2 === 0) return;

        ctx.save();
        ctx.translate(this.x + this.w / 2, this.y + this.h / 2);
        if (this.facingDirection === 'left') ctx.scale(-1, 1);

        if (this.activePowerState === 'SPEEDY') ctx.fillStyle = '#ff9800';
        else if (this.activePowerState === 'SHIELD') ctx.fillStyle = '#00bcd4';
        else ctx.fillStyle = '#f44336'; 

        ctx.fillRect(-this.w / 2, -this.h / 2, this.w, this.h);
        
        ctx.fillStyle = '#0d47a1';
        let step = Math.sin(this.animationTick) * 6;
        if (!this.isGrounded) step = 4;
        ctx.fillRect(-this.w / 4, this.h / 2 - 8, 6, 8 + (step > 0 ? -step : step));

        ctx.fillStyle = '#ffdbb5';
        ctx.fillRect(this.w / 2 - 8, -this.h / 2 + 4, 8, 10);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(this.w / 2 - 4, -this.h / 2 + 6, 4, 4);

        ctx.restore();
    }
}

class Enemy extends VectorEntity {
    constructor(x, y, trackPattern = 'walker') {
        super(x, y, 32, 32);
        this.trackPattern = trackPattern;
        this.vx = -1.2;
        this.sinBaseY = y;
        this.timeClock = 0;
    }

    update(blocks) {
        this.timeClock += 0.05;

        if (this.trackPattern === 'walker') {
            this.vy += SETTINGS.WORLD_GRAVITY;
            this.x += this.vx;

            let mine = this.getAABB();
            for (let b of blocks) {
                if (b.isHidden && !b.revealedFromBelow) continue;
                if (mine.left < b.x + b.w && mine.right > b.x && mine.top < b.y + b.h && mine.bottom > b.y) {
                    this.vx *= -1;
                    this.x += this.vx;
                    break;
                }
            }

            this.y += this.vy;
            mine = this.getAABB();
            for (let b of blocks) {
                if (b.isHidden && !b.revealedFromBelow) continue;
                if (mine.left < b.x + b.w && mine.right > b.x && mine.top < b.y + b.h && mine.bottom > b.y) {
                    if (this.vy > 0) { this.y = b.y - this.h; this.vy = 0; }
                }
            }
        } else if (this.trackPattern === 'flyer') {
            this.x += this.vx;
            this.y = this.sinBaseY + Math.sin(this.timeClock * 2) * 45;
            if (this.x < 10 || this.x > 3200) this.vx *= -1;
        }
    }

    draw(ctx) {
        ctx.fillStyle = this.trackPattern === 'walker' ? '#4a148c' : '#006064'; 
        ctx.fillRect(this.x, this.y, this.w, this.h);

        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(this.x + 6, this.y + 6, 6, 8);
        ctx.fillRect(this.x + 20, this.y + 6, 6, 8);
    }
}

class Block {
    constructor(x, y, type = 'solid') {
        this.x = x; this.y = y;
        this.w = SETTINGS.TILE_SIZE; this.h = SETTINGS.TILE_SIZE;
        this.type = type; 
        this.isHidden = (type === 'hidden');
        this.revealedFromBelow = false;
        this.markedForDeadPool = false;
    }

    draw(ctx) {
        if (this.isHidden && !this.revealedFromBelow) return;

        if (this.type === 'solid') {
            ctx.fillStyle = '#795548'; 
            ctx.fillRect(this.x, this.y, this.w, this.h);
            ctx.strokeStyle = '#3e2723';
            ctx.strokeRect(this.x, this.y, this.w, this.h);
        } else if (this.type === 'breakable') {
            ctx.fillStyle = '#d84315'; 
            ctx.fillRect(this.x, this.y, this.w, this.h);
            ctx.strokeStyle = '#5e1b00';
            ctx.strokeRect(this.x, this.y, this.w, this.h);
        } else if (this.type === 'hidden' && this.revealedFromBelow) {
            ctx.fillStyle = '#9e9e9e'; 
            ctx.fillRect(this.x, this.y, this.w, this.h);
            ctx.strokeRect(this.x, this.y, this.w, this.h);
        } else if (this.type === 'goal') {
            ctx.fillStyle = '#4caf50'; 
            ctx.fillRect(this.x, this.y, this.w, this.h);
            ctx.fillStyle = '#fff';
            ctx.font = '10px Courier';
            ctx.fillText("EXIT", this.x + 4, this.y + 20);
        }
    }
}

class Coin {
    constructor(x, y) {
        this.x = x; this.y = y;
        this.w = 16; this.h = 22;
        this.markedForDeadPool = false;
    }
    update() {}
    draw(ctx) {
        ctx.fillStyle = '#ffc107'; 
        ctx.fillRect(this.x, this.y, this.w, this.h);
        ctx.fillStyle = '#fff9c4';
        ctx.fillRect(this.x + 4, this.y + 4, 4, 14);
    }
}

class PowerUp {
    constructor(x, y, kind) {
        this.x = x; this.y = y;
        this.w = 24; this.h = 24;
        this.kind = kind; 
        this.markedForDeadPool = false;
    }
    update() {}
    draw(ctx) {
        ctx.fillStyle = this.kind === 'SPEEDY' ? '#ff5722' : '#2196f3';
        ctx.beginPath();
        ctx.arc(this.x + 12, this.y + 12, 12, 0, Math.PI * 2);
        ctx.fill();
    }
}

// =============================================================================
// 5. PARALLAX LAYER BACKGROUND ENGINE
// =============================================================================
const EnvironmentBackground = {
    render(ctx, cameraX) {
        ctx.fillStyle = '#5c94fc';
        ctx.fillRect(0, 0, 800, 480);

        ctx.fillStyle = '#4b7ccc';
        let mountOffset = -(cameraX * 0.15) % 400;
        for (let i = 0; i < 4; i++) {
            let cx = mountOffset + (i * 400);
            ctx.beginPath();
            ctx.moveTo(cx, 480);
            ctx.lineTo(cx + 200, 180);
            ctx.lineTo(cx + 400, 480);
            ctx.fill();
        }

        ctx.fillStyle = '#68a24c';
        let hillOffset = -(cameraX * 0.4) % 300;
        for (let i = 0; i < 5; i++) {
            let hx = hillOffset + (i * 300);
            ctx.beginPath();
            ctx.arc(hx + 150, 480, 140, Math.PI, 0);
            ctx.fill();
        }
    }
};

// =============================================================================
// 6. VOLATILE GRAPHICS PARTICLE EMITTER LAYER
// =============================================================================
const ParticleEmitter = {
    pool: [],
    burst(x, y, color, count = 8) {
        for (let i = 0; i < count; i++) {
            this.pool.push({
                x: x, y: y,
                vx: (Math.random() - 0.5) * 8,
                vy: (Math.random() - 0.5) * 8 - 3,
                color: color,
                alpha: 1.0,
                decay: 0.02 + Math.random() * 0.03
            });
        }
    },
    update() {
        for (let i = this.pool.length - 1; i >= 0; i--) {
            let p = this.pool[i];
            p.x += p.vx; p.y += p.vy;
            p.vy += 0.2; 
            p.alpha -= p.decay;
            if (p.alpha <= 0) this.pool.splice(i, 1);
        }
    },
    draw(ctx, cameraX) {
        ctx.save();
        ctx.translate(-cameraX, 0);
        for (let p of this.pool) {
            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.alpha;
            ctx.fillRect(p.x, p.y, 5, 5);
        }
        ctx.restore();
    }
};

// =============================================================================
// 7. LEVEL GENERATION PARSER ENVIRONMENT MAPS
// =============================================================================
class Level {
    constructor() {
        this.blocks = [];
        this.enemies = [];
        this.dynamics = []; 
        
        this.rawMapSchema = [
            "                                                                                                    ",
            "                                                                                                    ",
            "                                                                                                    ",
            "                                                                                                    ",
            "                                                                                                    ",
            "                            B?B                                                                     ",
            "                                         F                                                          ",
            "                    B?B                                   B?B?B                                     ",
            "                                                                                                    ",
            "             BBB            W                 W                                                     ",
            "                                                                                         G          ",
            "       B?B                                                                               G          ",
            "                                 E                                   E                   G          ",
            "##################################   #################################   ###########################",
            "##################################   #################################   ###########################"
        ];
        this.parseBlueprint();
    }

    parseBlueprint() {
        for (let row = 0; row < this.rawMapSchema.length; row++) {
            for (let col = 0; col < this.rawMapSchema[row].length; col++) {
                let glyph = this.rawMapSchema[row][col];
                let targetX = col * SETTINGS.TILE_SIZE;
                let targetY = row * SETTINGS.TILE_SIZE;

                switch (glyph) {
                    case '#': this.blocks.push(new Block(targetX, targetY, 'solid')); break;
                    case 'B': this.blocks.push(new Block(targetX, targetY, 'breakable')); break;
                    case '?': this.blocks.push(new Block(targetX, targetY, 'hidden')); break;
                    case 'G': this.blocks.push(new Block(targetX, targetY, 'goal')); break;
                    case 'W': this.enemies.push(new Enemy(targetX, targetY, 'walker')); break;
                    case 'F': this.enemies.push(new Enemy(targetX, targetY, 'flyer')); break;
                    case 'E': this.dynamics.push(new Coin(targetX + 8, targetY + 4)); break;
                }
            }
        }
    }
}

// =============================================================================
// 8. PIPELINE ORCHESTRATOR FRAMEWORK (MAIN GAME LOOPER ENGINE)
// =============================================================================
const Engine = {
    canvas: null, ctx: null,
    player: null, activeLevel: null,
    cameraX: 0,
    machineState: 'START_SCREEN', 
    frameTicks: 0, lastTime: 0,

    init() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        Controls.init();
        this.restartCurrentRun();
        
        window.requestAnimationFrame((ts) => this.executionLoop(ts));
    },

    restartCurrentRun() {
        this.player = new Player(100, 200);
        this.activeLevel = new Level();
        this.cameraX = 0;
        this.changeState('START_SCREEN');
    },

    startGameplay() {
        this.changeState('LIVE_PLAY');
    },

    changeState(targetState) {
        document.getElementById('scr-start').classList.add('hidden');
        document.getElementById('scr-gameover').classList.add('hidden');
        document.getElementById('scr-win').classList.add('hidden');

        this.machineState = targetState;
        if (targetState === 'START_SCREEN') document.getElementById('scr-start').classList.remove('hidden');
        if (targetState === 'GAMEOVER_SCREEN') document.getElementById('scr-gameover').classList.remove('hidden');
        if (targetState === 'WIN_SCREEN') document.getElementById('scr-win').classList.remove('hidden');
    },

    executionLoop(timeStamp) {
        let dt = timeStamp - this.lastTime;
        this.lastTime = timeStamp;
        this.frameTicks = Math.round(1000 / dt);
        document.getElementById('db-fps').innerText = isNaN(this.frameTicks) ? 60 : this.frameTicks;

        this.update();
        this.draw();

        window.requestAnimationFrame((ts) => this.executionLoop(ts));
    },

    update() {
        if (this.machineState !== 'LIVE_PLAY') return;

        this.player.update(this.activeLevel.blocks, this.activeLevel.dynamics);

        this.activeLevel.blocks = this.activeLevel.blocks.filter(b => !b.markedForDeadPool);
        this.activeLevel.dynamics = this.activeLevel.dynamics.filter(d => !d.markedForDeadPool);

        for (let item of this.activeLevel.dynamics) {
            item.update();
            if (Math.abs((this.player.x + this.player.w/2) - (item.x + item.w/2)) < (this.player.w/2 + item.w/2) &&
                Math.abs((this.player.y + this.player.h/2) - (item.y + item.h/2)) < (this.player.h/2 + item.h/2)) {
                
                if (item instanceof Coin) {
                    item.markedForDeadPool = true;
                    this.player.coins++;
                    this.player.score += 200;
                    SoundFX.play('coin');
                    ParticleEmitter.burst(item.x + 8, item.y + 11, '#ffeb3b', 6);
                } else if (item instanceof PowerUp) {
                    item.markedForDeadPool = true;
                    this.player.mutatePower(item.kind);
                }
            }
        }

        for (let i = this.activeLevel.enemies.length - 1; i >= 0; i--) {
            let e = this.activeLevel.enemies[i];
            e.update(this.activeLevel.blocks);

            let pBounds = this.player.getAABB();
            let eBounds = e.getAABB();

            if (pBounds.left < eBounds.right && pBounds.right > eBounds.left && pBounds.top < eBounds.bottom && pBounds.bottom > eBounds.top) {
                if (this.player.vy > 0 && (this.player.y + this.player.h - this.player.vy) <= e.y + 12) {
                    this.player.vy = -7.5; 
                    this.player.score += 500;
                    SoundFX.play('stomp');
                    ParticleEmitter.burst(e.x + 16, e.y + 16, '#7b1fa2', 10);
                    this.activeLevel.enemies.splice(i, 1);
                } else {
                    this.player.inflictDamage();
                }
            }
        }

        ParticleEmitter.update();

        // Camera smoothly locks on Mario as he zooms through the stage map layout
        let focalPointTarget = this.player.x - 200;
        this.cameraX += (focalPointTarget - this.cameraX) * 0.1;
        if (this.cameraX < 0) this.cameraX = 0;
        if (this.cameraX > 2400) this.cameraX = 2400; 
    },

    draw() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        EnvironmentBackground.render(this.ctx, this.cameraX);

        this.ctx.save();
        this.ctx.translate(-this.cameraX, 0);

        for (let block of this.activeLevel.blocks) block.draw(this.ctx);
        for (let item of this.activeLevel.dynamics) item.draw(this.ctx);
        for (let enemy of this.activeLevel.enemies) enemy.draw(this.ctx);

        this.player.draw(this.ctx);

        this.ctx.restore();

        ParticleEmitter.draw(this.ctx, this.cameraX);
    }
};

window.onload = () => { Engine.init(); };