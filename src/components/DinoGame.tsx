import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Volume2, VolumeX, RotateCcw, Trophy, ArrowUp, ArrowDown } from 'lucide-react';
import { audioEngine } from '../utils/audio';

interface Obstacle {
  type: 'cactus' | 'cactus_group' | 'bird';
  x: number;
  y: number;
  width: number;
  height: number;
  birdHeightLevel?: 'low' | 'mid' | 'high';
}

interface Cloud {
  x: number;
  y: number;
  speed: number;
  width: number;
}

export const DinoGame: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // React states for UI HUD and controls
  const [scoreDisplay, setScoreDisplay] = useState('00000');
  const [highScoreDisplay, setHighScoreDisplay] = useState('00000');
  const [isGameOver, setIsGameOver] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(audioEngine.getIsMuted());
  const [isNightMode, setIsNightMode] = useState(false);
  const [flashScore, setFlashScore] = useState(false);

  // References for mutable game loop state (avoids React render lag in 60fps canvas)
  const gameStateRef = useRef({
    score: 0,
    highScore: 0,
    speed: 6,
    baseSpeed: 6,
    frameCount: 0,
    gameOver: false,
    isRunning: false,
    groundOffset: 0,
    nextObstacleTimer: 60,
    flashTimer: 0,
    isDucking: false,
    dino: {
      x: 50,
      y: 170, // GROUND_Y (210) - 40
      width: 40,
      height: 40,
      vy: 0,
      gravity: 0.7,
      jumpStrength: -12,
      isGrounded: true,
    },
    obstacles: [] as Obstacle[],
    clouds: [] as Cloud[],
  });

  const GROUND_Y = 210;
  const CANVAS_WIDTH = 800;
  const CANVAS_HEIGHT = 250;

  // Initialize clouds
  useEffect(() => {
    const clouds: Cloud[] = [
      { x: 150, y: 45, speed: 0.8, width: 46 },
      { x: 420, y: 70, speed: 0.5, width: 40 },
      { x: 680, y: 35, speed: 0.7, width: 52 },
    ];
    gameStateRef.current.clouds = clouds;

    // Load High Score from localStorage
    try {
      const saved = (localStorage.getItem('wasteland_hi_score') ?? localStorage.getItem('dino_hi_score'));
      if (saved) {
        const val = parseInt(saved, 10) || 0;
        gameStateRef.current.highScore = val;
        setHighScoreDisplay(String(val).padStart(5, '0'));
      }
    } catch {
      // ignore
    }
  }, []);

  // Jump action
  const jump = useCallback(() => {
    audioEngine.init();
    const state = gameStateRef.current;
    if (!state.isRunning || state.gameOver) {
      restartGame();
      return;
    }

    if (state.dino.isGrounded) {
      state.dino.vy = state.dino.jumpStrength;
      state.dino.isGrounded = false;
      state.isDucking = false;
      audioEngine.playJump();
    }
  }, []);

  // Duck action
  const setDucking = useCallback((ducking: boolean) => {
    const state = gameStateRef.current;
    if (!state.isRunning || state.gameOver) return;

    state.isDucking = ducking;
    if (ducking && !state.dino.isGrounded) {
      // Fast drop when pressing down in air
      state.dino.vy += 6;
    }
  }, []);

  // Restart game
  const restartGame = useCallback(() => {
    audioEngine.init();
    const state = gameStateRef.current;
    state.score = 0;
    state.speed = state.baseSpeed;
    state.obstacles = [];
    state.gameOver = false;
    state.isRunning = true;
    state.nextObstacleTimer = 60;
    state.isDucking = false;
    state.dino.y = GROUND_Y - 40;
    state.dino.vy = 0;
    state.dino.isGrounded = true;

    setIsGameOver(false);
    setIsPlaying(true);
    setScoreDisplay('00000');
    setIsNightMode(false);
  }, []);

  // Toggle Mute
  const handleToggleMute = () => {
    const muted = audioEngine.toggleMute();
    setIsMuted(muted);
  };

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        jump();
      } else if (e.code === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setDucking(true);
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        restartGame();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setDucking(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [jump, setDucking, restartGame]);

  // Main Canvas Render & Game Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationId: number;

    // Check AABB collision with margin
    const checkCollision = (
      r1: { x: number; y: number; width: number; height: number },
      r2: { x: number; y: number; width: number; height: number }
    ) => {
      const padX = 6;
      const padY = 6;
      return (
        r1.x + padX < r2.x + r2.width &&
        r1.x + r1.width - padX > r2.x &&
        r1.y + padY < r2.y + r2.height &&
        r1.y + r1.height - padY > r2.y
      );
    };

    // Draw pixel cloud
    const drawCloud = (c: Cloud, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(c.x + 10, c.y, c.width - 20, 10);
      ctx.fillRect(c.x + 4, c.y + 6, c.width - 8, 8);
      ctx.fillRect(c.x, c.y + 10, c.width, 6);
    };

    // Draw Dino Sprite
    const drawDino = (
      dino: { x: number; y: number; width: number; height: number; isGrounded: boolean },
      isDucking: boolean,
      frameCount: number,
      fgColor: string,
      bgColor: string
    ) => {
      ctx.fillStyle = fgColor;

      if (isDucking && dino.isGrounded) {
        // Ducking Dino Sprite
        const curY = GROUND_Y - 26;
        // Body elongated
        ctx.fillRect(dino.x, curY + 6, 50, 14);
        // Head & Snout
        ctx.fillRect(dino.x + 36, curY, 20, 12);
        // Eye
        ctx.fillStyle = bgColor;
        ctx.fillRect(dino.x + 46, curY + 2, 4, 4);
        ctx.fillStyle = fgColor;
        // Ducking feet
        const leg = Math.floor(frameCount / 4) % 2 === 0;
        ctx.fillRect(dino.x + 10 + (leg ? 6 : 0), curY + 20, 6, 6);
        ctx.fillRect(dino.x + 28 - (leg ? 6 : 0), curY + 20, 6, 6);
      } else {
        // Standing / Running Dino
        // Body
        ctx.fillRect(dino.x + 10, dino.y, 24, 30);
        // Back tail
        ctx.fillRect(dino.x, dino.y + 10, 10, 12);
        ctx.fillRect(dino.x + 4, dino.y + 6, 6, 6);
        // Head & Snout
        ctx.fillRect(dino.x + 20, dino.y - 12, 22, 18);
        ctx.fillRect(dino.x + 34, dino.y - 8, 10, 10); // Snout
        // Eye
        ctx.fillStyle = bgColor;
        ctx.fillRect(dino.x + 28, dino.y - 8, 4, 4);
        ctx.fillStyle = fgColor;
        // Front arm
        ctx.fillRect(dino.x + 30, dino.y + 12, 6, 4);

        // Legs
        if (!dino.isGrounded) {
          // In-air legs
          ctx.fillRect(dino.x + 14, dino.y + 30, 6, 6);
          ctx.fillRect(dino.x + 24, dino.y + 26, 6, 10);
        } else {
          // Running legs alternating
          const step = Math.floor(frameCount / 5) % 2 === 0;
          ctx.fillRect(dino.x + 12 + (step ? 0 : 8), dino.y + 30, 6, 10);
          ctx.fillRect(dino.x + 24 - (step ? 0 : 8), dino.y + 30, 6, 10);
        }
      }
    };

    // Draw Cactus
    const drawCactus = (obs: Obstacle, fgColor: string) => {
      ctx.fillStyle = fgColor;
      // Main trunk
      const trunkWidth = Math.max(10, obs.width * 0.4);
      const trunkX = obs.x + (obs.width - trunkWidth) / 2;
      ctx.fillRect(trunkX, obs.y, trunkWidth, obs.height);

      // Left branch
      ctx.fillRect(obs.x, obs.y + obs.height * 0.35, trunkX - obs.x + 2, 6);
      ctx.fillRect(obs.x, obs.y + obs.height * 0.2, 5, obs.height * 0.2);

      // Right branch
      const rightX = trunkX + trunkWidth - 2;
      ctx.fillRect(rightX, obs.y + obs.height * 0.45, obs.x + obs.width - rightX, 6);
      ctx.fillRect(obs.x + obs.width - 5, obs.y + obs.height * 0.3, 5, obs.height * 0.2);

      // Extra spines/texture
      ctx.fillRect(trunkX + 2, obs.y - 2, trunkWidth - 4, 2);
    };

    // Draw Bird
    const drawBird = (obs: Obstacle, frameCount: number, fgColor: string, bgColor: string) => {
      ctx.fillStyle = fgColor;
      // Main fuselage
      ctx.fillRect(obs.x + 6, obs.y + 6, obs.width - 10, 8);
      // Beak & Head
      ctx.fillRect(obs.x, obs.y + 4, 8, 6);
      ctx.fillStyle = bgColor;
      ctx.fillRect(obs.x + 4, obs.y + 4, 2, 2); // Eye
      ctx.fillStyle = fgColor;

      // Wing flapping (toggles every 8 frames)
      const isWingUp = Math.floor(frameCount / 8) % 2 === 0;
      if (isWingUp) {
        ctx.fillRect(obs.x + 14, obs.y - 8, 8, 14);
        ctx.fillRect(obs.x + 18, obs.y - 12, 6, 6);
      } else {
        ctx.fillRect(obs.x + 14, obs.y + 10, 8, 14);
        ctx.fillRect(obs.x + 18, obs.y + 18, 6, 6);
      }
    };

    const renderLoop = () => {
      const state = gameStateRef.current;

      // Colors based on Day/Night
      const isNight = isNightMode;
      const fgColor = isNight ? '#e2e8f0' : '#535353';
      const bgColor = isNight ? '#1e293b' : '#ffffff';
      const subColor = isNight ? '#64748b' : '#888888';
      const cloudColor = isNight ? '#334155' : '#e2e8f0';

      if (state.isRunning && !state.gameOver) {
        state.frameCount++;
        state.score += 0.15;

        // Day/Night switch every 700 points
        const curScoreInt = Math.floor(state.score);
        const nightPeriod = Math.floor(curScoreInt / 700) % 2 === 1;
        if (nightPeriod !== isNightMode) {
          setIsNightMode(nightPeriod);
        }

        // Milestone audio & flash every 100 points
        if (curScoreInt > 0 && curScoreInt % 100 === 0 && Math.floor(state.score - 0.15) % 100 !== 0) {
          audioEngine.playScore();
          state.flashTimer = 70; // flash score for ~1.2s
        }

        if (state.flashTimer > 0) {
          state.flashTimer--;
          setFlashScore(Math.floor(state.flashTimer / 8) % 2 === 0);
        } else {
          setFlashScore(false);
        }

        setScoreDisplay(String(curScoreInt).padStart(5, '0'));

        // Speed ramp up with score
        state.speed = state.baseSpeed + Math.floor(state.score / 150) * 0.5;

        // Update Dino Physics
        const dino = state.dino;
        dino.y += dino.vy;
        dino.vy += dino.gravity;

        const currentDinoHeight = state.isDucking && dino.isGrounded ? 26 : 40;
        const currentDinoYFloor = GROUND_Y - currentDinoHeight;

        if (dino.y >= currentDinoYFloor) {
          dino.y = currentDinoYFloor;
          dino.vy = 0;
          dino.isGrounded = true;
        }

        // Clouds move slowly
        state.clouds.forEach((cloud) => {
          cloud.x -= cloud.speed;
          if (cloud.x + cloud.width < 0) {
            cloud.x = CANVAS_WIDTH + Math.random() * 80;
            cloud.y = 30 + Math.random() * 55;
          }
        });

        // Obstacles generation
        state.nextObstacleTimer--;
        if (state.nextObstacleTimer <= 0) {
          // Bird starts appearing when score > 200 with 35% probability
          const canSpawnBird = state.score > 200 && Math.random() < 0.35;
          if (canSpawnBird) {
            const heightTypes: ('low' | 'mid' | 'high')[] = ['low', 'mid', 'high'];
            const chosenHeight = heightTypes[Math.floor(Math.random() * heightTypes.length)];
            let birdY = GROUND_Y - 32; // low: must jump over
            if (chosenHeight === 'mid') birdY = GROUND_Y - 50; // mid: duck or well-timed jump
            if (chosenHeight === 'high') birdY = GROUND_Y - 72; // high: can run beneath

            state.obstacles.push({
              type: 'bird',
              x: CANVAS_WIDTH,
              y: birdY,
              width: 38,
              height: 24,
              birdHeightLevel: chosenHeight,
            });
          } else {
            // Cactus (single or pair)
            const isGroup = Math.random() < 0.3;
            const cactusHeight = 35 + Math.random() * 15;
            const cactusWidth = isGroup ? 38 + Math.random() * 10 : 22 + Math.random() * 10;
            state.obstacles.push({
              type: isGroup ? 'cactus_group' : 'cactus',
              x: CANVAS_WIDTH,
              y: GROUND_Y - cactusHeight,
              width: cactusWidth,
              height: cactusHeight,
            });
          }

          // Randomize next interval dynamically scaled with current speed
          const minGap = Math.max(38, 75 - state.speed * 2.2);
          const maxGap = Math.max(65, 125 - state.speed * 2.5);
          state.nextObstacleTimer = Math.floor(minGap + Math.random() * (maxGap - minGap));
        }

        // Dino hitbox dimensions
        const dinoHitbox = {
          x: dino.x,
          y: state.isDucking && dino.isGrounded ? GROUND_Y - 26 : dino.y,
          width: state.isDucking && dino.isGrounded ? 50 : dino.width,
          height: state.isDucking && dino.isGrounded ? 26 : dino.height,
        };

        // Update obstacles & collision test
        for (let i = state.obstacles.length - 1; i >= 0; i--) {
          const obs = state.obstacles[i];
          obs.x -= state.speed;

          if (checkCollision(dinoHitbox, obs)) {
            state.gameOver = true;
            setIsGameOver(true);
            setIsPlaying(false);
            audioEngine.playHit();

            if (state.score > state.highScore) {
              const newHi = Math.floor(state.score);
              state.highScore = newHi;
              setHighScoreDisplay(String(newHi).padStart(5, '0'));
              try {
                localStorage.setItem('wasteland_hi_score', String(newHi));
              } catch {
                // ignore
              }
            }
          }

          if (obs.x + obs.width < -10) {
            state.obstacles.splice(i, 1);
          }
        }
      }

      // --- Draw Canvas Scene ---
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      // Clouds
      state.clouds.forEach((c) => drawCloud(c, cloudColor));

      // Ground line & textures
      state.groundOffset = (state.groundOffset + state.speed) % 40;
      ctx.strokeStyle = fgColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      ctx.lineTo(CANVAS_WIDTH, GROUND_Y);
      ctx.stroke();

      // Ground details (specks)
      ctx.fillStyle = subColor;
      for (let i = 0; i < CANVAS_WIDTH + 40; i += 35) {
        const px = i - state.groundOffset;
        ctx.fillRect(px, GROUND_Y + 7, 10, 2);
        ctx.fillRect(px + 18, GROUND_Y + 14, 5, 2);
        ctx.fillRect(px + 28, GROUND_Y + 9, 3, 2);
      }

      // Obstacles
      state.obstacles.forEach((obs) => {
        if (obs.type === 'bird') {
          drawBird(obs, state.frameCount, fgColor, bgColor);
        } else {
          drawCactus(obs, fgColor);
        }
      });

      // Dino
      drawDino(state.dino, state.isDucking, state.frameCount, fgColor, bgColor);

      // Initial idle screen prompt
      if (!state.isRunning && !state.gameOver) {
        ctx.fillStyle = fgColor;
        ctx.font = 'bold 18px "Courier New", Courier, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('點擊畫面 或 按 空白鍵 開始奔跑', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 10);
        ctx.font = '13px "Courier New", Courier, monospace';
        ctx.fillStyle = subColor;
        ctx.fillText('按住 ↓ 蹲下避開高處障礙', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 18);
      }

      // Game Over overlay
      if (state.gameOver) {
        ctx.fillStyle = isNight ? 'rgba(30, 41, 59, 0.75)' : 'rgba(255, 255, 255, 0.8)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        ctx.fillStyle = fgColor;
        ctx.font = 'bold 26px "Courier New", Courier, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('G A M E   O V E R', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 20);

        ctx.font = 'bold 14px "Courier New", Courier, monospace';
        ctx.fillStyle = subColor;
        ctx.fillText('按 空白鍵 或 點擊重啟遊戲', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 16);

        // Restart badge
        ctx.strokeStyle = fgColor;
        ctx.lineWidth = 2;
        ctx.strokeRect(CANVAS_WIDTH / 2 - 24, CANVAS_HEIGHT / 2 + 32, 48, 28);
        ctx.font = '18px sans-serif';
        ctx.fillStyle = fgColor;
        ctx.fillText('↻', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 52);
      }

      animationId = requestAnimationFrame(renderLoop);
    };

    animationId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animationId);
  }, [isNightMode]);

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col items-center">
      {/* HUD Header Bar */}
      <div className="w-full flex items-center justify-between pb-3 px-1 border-b border-neutral-300 dark:border-neutral-700">
        <div className="flex items-center space-x-2">
          <span className="inline-block w-3 h-3 bg-neutral-700 dark:bg-neutral-300 rounded-xs" />
          <h1 className="text-sm md:text-base font-bold tracking-wider font-mono uppercase text-neutral-800 dark:text-neutral-200">
            Wasteland Dash
          </h1>
        </div>

        <div className="flex items-center space-x-4 font-mono font-bold text-sm md:text-base">
          <div className="flex items-center space-x-1 text-neutral-500 dark:text-neutral-400">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>HI</span>
            <span className="tracking-widest text-neutral-600 dark:text-neutral-300">{highScoreDisplay}</span>
          </div>

          <div
            className={`tracking-widest px-2 py-0.5 rounded-sm transition-colors ${
              flashScore
                ? 'bg-amber-400 text-neutral-900 font-extrabold'
                : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100'
            }`}
          >
            {scoreDisplay}
          </div>

          <button
            onClick={handleToggleMute}
            aria-label={isMuted ? '開啟音效' : '靜音'}
            className="p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors"
            title={isMuted ? '音效已關閉（點擊開啟）' : '音效開啟中（點擊靜音）'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-neutral-400" /> : <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
          </button>
        </div>
      </div>

      {/* Game Canvas Container */}
      <div
        ref={containerRef}
        className={`relative w-full mt-4 rounded-t-lg overflow-hidden border-2 transition-colors duration-500 ${
          isNightMode
            ? 'border-neutral-700 bg-slate-900 shadow-lg'
            : 'border-neutral-700 bg-white shadow-md'
        }`}
      >
        <canvas
          id="gameCanvas"
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="w-full h-auto block select-none cursor-pointer touch-none"
          onClick={jump}
          onTouchStart={(e) => {
            e.preventDefault();
            jump();
          }}
        />

        {/* Day/Night indicator badge */}
        <div className="absolute top-2 left-3 text-[11px] font-mono font-medium text-neutral-400 select-none pointer-events-none">
          {isNightMode ? '☾ NIGHT' : '☼ DAY'}
        </div>
      </div>

      {/* Ground border line */}
      <div className="w-full h-1 bg-neutral-700 dark:bg-neutral-600 rounded-b-sm" />

      {/* Control Tips & Touch Pad */}
      <div className="w-full mt-4 flex flex-col md:flex-row items-center justify-between gap-3 text-xs md:text-sm font-mono text-neutral-600 dark:text-neutral-400">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span>操作指南：</span>
          <span className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-neutral-800 dark:text-neutral-200 font-semibold">
            空白鍵
          </span>
          <span>或</span>
          <span className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-neutral-800 dark:text-neutral-200 font-semibold">
            ↑
          </span>
          <span>跳躍</span>
          <span className="mx-1 text-neutral-400">|</span>
          <span className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-neutral-800 dark:text-neutral-200 font-semibold">
            ↓
          </span>
          <span>蹲下 / 快速下墜</span>
          <span className="mx-1 text-neutral-400">|</span>
          <span className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-neutral-800 dark:text-neutral-200 font-semibold">
            R
          </span>
          <span>重啟</span>
        </div>

        <div className="flex items-center space-x-2">
          {isGameOver && (
            <button
              onClick={restartGame}
              className="flex items-center space-x-1 px-3 py-1.5 bg-neutral-800 hover:bg-neutral-900 dark:bg-neutral-200 dark:hover:bg-white text-white dark:text-neutral-900 rounded font-semibold text-xs transition-colors shadow-sm"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重新開始</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile Touch Action Buttons (Visible for touch devices) */}
      <div className="w-full mt-5 grid grid-cols-2 gap-3 sm:hidden">
        <button
          type="button"
          onTouchStart={(e) => {
            e.preventDefault();
            jump();
          }}
          onClick={jump}
          className="flex items-center justify-center space-x-2 py-3.5 bg-neutral-800 active:bg-neutral-950 text-white rounded-lg font-mono font-bold text-sm shadow-sm select-none"
        >
          <ArrowUp className="w-5 h-5" />
          <span>跳躍 (JUMP)</span>
        </button>

        <button
          type="button"
          onTouchStart={(e) => {
            e.preventDefault();
            setDucking(true);
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            setDucking(false);
          }}
          onMouseDown={() => setDucking(true)}
          onMouseUp={() => setDucking(false)}
          className="flex items-center justify-center space-x-2 py-3.5 bg-neutral-200 active:bg-neutral-300 dark:bg-neutral-800 dark:active:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-lg font-mono font-bold text-sm select-none"
        >
          <ArrowDown className="w-5 h-5" />
          <span>蹲下 (DUCK)</span>
        </button>
      </div>
    </div>
  );
};
