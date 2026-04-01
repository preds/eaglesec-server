const express = require('express');
const cors = require('cors');
const app = express();
const port = process.env.PORT || 3000;

// Récupérer le token Mapbox depuis les variables d'environnement
const MAPBOX_TOKEN = process.env.MAPBOX_TOKEN || '';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

let locations = [];
let lastTimestamp = null;

// Logging
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// Test endpoint
app.get('/test', (req, res) => {
  res.json({ 
    status: 'ok', 
    message: 'Serveur EagleSec fonctionne correctement',
    time: new Date().toISOString()
  });
});

// Recevoir les positions
app.post('/api/location', (req, res) => {
  const location = req.body;
  
  // Vérifier si c'est une nouvelle position (éviter les doublons)
  const isNew = lastTimestamp ? 
    new Date(location.timestamp).getTime() > lastTimestamp : true;
  
  if (isNew) {
    location.received_at = new Date().toISOString();
    
    // Calculer la distance depuis la dernière position
    if (locations.length > 0) {
      const last = locations[locations.length - 1];
      const distance = calculateDistance(
        last.latitude, last.longitude,
        location.latitude, location.longitude
      );
      location.distance_from_last = Math.round(distance);
      location.speed_ms = distance / (new Date(location.timestamp) - new Date(last.timestamp)) * 1000;
      location.speed_kmh = Math.round(location.speed_ms * 3.6);
    }
    
    locations.push(location);
    lastTimestamp = new Date(location.timestamp).getTime();
    
    // Garder seulement les 1000 dernières positions
    if (locations.length > 1000) locations.shift();
    
    console.log(`📍 Position: ${location.latitude}, ${location.longitude}`);
    if (location.speed_kmh) console.log(`🚗 Vitesse: ${location.speed_kmh} km/h`);
    if (location.distance_from_last) console.log(`📏 Distance: ${location.distance_from_last}m`);
    console.log(`📊 Total positions: ${locations.length}`);
  }
  
  res.json({ 
    status: 'success', 
    id: locations.length,
    message: 'Position enregistrée'
  });
});

// Calculer la distance entre deux points (formule de Haversine)
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Rayon de la Terre en mètres
  const φ1 = lat1 * Math.PI/180;
  const φ2 = lat2 * Math.PI/180;
  const Δφ = (lat2-lat1) * Math.PI/180;
  const Δλ = (lon2-lon1) * Math.PI/180;

  const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ/2) * Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

  return R * c;
}

// Récupérer les positions
app.get('/api/locations', (req, res) => {
  res.json(locations);
});

// Récupérer la dernière position
app.get('/api/location/last', (req, res) => {
  if (locations.length === 0) {
    return res.json({ status: 'no_data' });
  }
  res.json(locations[locations.length - 1]);
});

// Récupérer les statistiques
app.get('/api/stats', (req, res) => {
  if (locations.length < 2) {
    return res.json({ total_distance: 0, max_speed: 0, avg_speed: 0 });
  }
  
  let totalDistance = 0;
  let maxSpeed = 0;
  let speeds = [];
  
  for (let i = 1; i < locations.length; i++) {
    const dist = calculateDistance(
      locations[i-1].latitude, locations[i-1].longitude,
      locations[i].latitude, locations[i].longitude
    );
    totalDistance += dist;
    
    if (locations[i].speed_kmh) {
      maxSpeed = Math.max(maxSpeed, locations[i].speed_kmh);
      speeds.push(locations[i].speed_kmh);
    }
  }
  
  const avgSpeed = speeds.length > 0 ? 
    Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0;
  
  res.json({
    total_distance: Math.round(totalDistance),
    max_speed: maxSpeed,
    avg_speed: avgSpeed,
    total_points: locations.length,
    first_position: locations[0]?.timestamp,
    last_position: locations[locations.length-1]?.timestamp
  });
});

// Interface web avec Mapbox
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>EagleSec Tracker - Live Tracking</title>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
        <link href="https://api.mapbox.com/mapbox-gl-js/v3.5.1/mapbox-gl.css" rel="stylesheet">
        <script src="https://api.mapbox.com/mapbox-gl-js/v3.5.1/mapbox-gl.js"></script>
        <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a2e; height: 100vh; overflow: hidden; }
            
            #map { width: 100%; height: 100vh; }
            
            .dashboard {
                position: absolute;
                top: 20px;
                right: 20px;
                z-index: 1000;
                background: rgba(0,0,0,0.85);
                backdrop-filter: blur(10px);
                border-radius: 16px;
                padding: 16px;
                color: white;
                min-width: 260px;
                font-size: 14px;
                border: 1px solid rgba(255,255,255,0.1);
                box-shadow: 0 8px 32px rgba(0,0,0,0.3);
                pointer-events: auto;
            }
            
            .dashboard h3 {
                font-size: 16px;
                margin-bottom: 12px;
                color: #4ade80;
                display: flex;
                align-items: center;
                gap: 8px;
            }
            
            .dashboard h3::before {
                content: "●";
                color: #4ade80;
                animation: pulse 1.5s infinite;
            }
            
            @keyframes pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.3; }
            }
            
            .stat-grid {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 12px;
                margin-bottom: 16px;
            }
            
            .stat-card {
                background: rgba(255,255,255,0.1);
                border-radius: 12px;
                padding: 10px;
                text-align: center;
            }
            
            .stat-value {
                font-size: 24px;
                font-weight: bold;
                color: #4ade80;
            }
            
            .stat-label {
                font-size: 10px;
                color: #9ca3af;
                margin-top: 4px;
            }
            
            .coords {
                font-family: monospace;
                font-size: 12px;
                background: rgba(0,0,0,0.5);
                padding: 8px;
                border-radius: 8px;
                margin-top: 12px;
                word-break: break-all;
            }
            
            .controls {
                position: absolute;
                bottom: 20px;
                left: 20px;
                right: 20px;
                z-index: 1000;
                display: flex;
                gap: 12px;
                justify-content: center;
                pointer-events: none;
            }
            
            button {
                pointer-events: auto;
                background: rgba(0,0,0,0.85);
                backdrop-filter: blur(10px);
                border: 1px solid rgba(255,255,255,0.2);
                color: white;
                padding: 12px 24px;
                border-radius: 40px;
                cursor: pointer;
                font-size: 14px;
                font-weight: 500;
                transition: all 0.2s;
                display: flex;
                align-items: center;
                gap: 8px;
            }
            
            button:hover {
                background: #4ade80;
                border-color: #4ade80;
                transform: scale(1.02);
            }
            
            .info-panel {
                position: absolute;
                bottom: 20px;
                right: 20px;
                z-index: 1000;
                background: rgba(0,0,0,0.7);
                backdrop-filter: blur(10px);
                border-radius: 12px;
                padding: 8px 12px;
                font-size: 11px;
                color: #9ca3af;
                pointer-events: none;
            }
            
            @media (max-width: 640px) {
                .dashboard { top: 10px; right: 10px; min-width: 200px; padding: 12px; }
                .stat-value { font-size: 18px; }
                button { padding: 8px 16px; font-size: 12px; }
            }
        </style>
    </head>
    <body>
        <div id="map"></div>
        
        <div class="dashboard" id="dashboard">
            <h3>📍 Live Tracking</h3>
            <div class="stat-grid">
                <div class="stat-card">
                    <div class="stat-value" id="distance">0</div>
                    <div class="stat-label">Distance (m)</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" id="speed">0</div>
                    <div class="stat-label">Vitesse (km/h)</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" id="points">0</div>
                    <div class="stat-label">Points</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" id="accuracy">0</div>
                    <div class="stat-label">Précision (m)</div>
                </div>
            </div>
            <div class="coords" id="coords">En attente de données...</div>
        </div>
        
        <div class="controls">
            <button onclick="centerOnUser()">🎯 Centrer</button>
            <button onclick="toggleRoute()">🗺️ Afficher/Cacher tracé</button>
            <button onclick="resetView()">🌍 Vue globale</button>
            <button onclick="loadLocations(true)">🔄 Actualiser</button>
        </div>
        
        <div class="info-panel">
            🛰️ Mise à jour temps réel | Données toutes les 30s
        </div>

        <script>
            // Récupérer le token depuis le serveur
            mapboxgl.accessToken = '${MAPBOX_TOKEN}';
            
            let map;
            let userMarker;
            let routeLayer = null;
            let routeCoordinates = [];
            let showRoute = true;
            let locationsData = [];
            let animationFrame = null;
            let currentIndex = 0;
            
            // Vérifier si le token est disponible
            if (!mapboxgl.accessToken || mapboxgl.accessToken === '') {
                console.error('Token Mapbox non configuré');
                document.getElementById('coords').innerHTML = '⚠️ Token Mapbox non configuré. Veuillez définir MAPBOX_TOKEN dans les variables d\'environnement.';
            }
            
            // Initialisation de la carte
            map = new mapboxgl.Map({
                container: 'map',
                style: 'mapbox://styles/mapbox/dark-v11',
                center: [0, 0],
                zoom: 13,
                pitch: 45,
                bearing: 0
            });
            
            map.addControl(new mapboxgl.NavigationControl(), 'top-right');
            map.addControl(new mapboxgl.FullscreenControl(), 'top-right');
            
            // Ajouter le terrain 3D
            map.on('load', () => {
                map.addSource('mapbox-dem', {
                    'type': 'raster-dem',
                    'url': 'mapbox://mapbox.mapbox-terrain-dem-v1',
                    'tileSize': 512,
                    'maxzoom': 14
                });
                map.setTerrain({ 'source': 'mapbox-dem', 'exaggeration': 1.5 });
            });
            
            // Centrer sur la position de l'utilisateur
            function centerOnUser() {
                if (locationsData.length > 0) {
                    const last = locationsData[locationsData.length - 1];
                    map.flyTo({
                        center: [last.longitude, last.latitude],
                        zoom: 16,
                        pitch: 60,
                        duration: 1500
                    });
                }
            }
            
            // Vue globale de tout le trajet
            function resetView() {
                if (routeCoordinates.length > 0) {
                    const bounds = routeCoordinates.reduce((bounds, coord) => {
                        return bounds.extend(coord);
                    }, new mapboxgl.LngLatBounds(routeCoordinates[0], routeCoordinates[0]));
                    map.fitBounds(bounds, { padding: 50, duration: 1000 });
                }
            }
            
            // Toggle l'affichage du tracé
            function toggleRoute() {
                showRoute = !showRoute;
                if (routeLayer && map.getLayer(routeLayer)) {
                    map.setLayoutProperty(routeLayer, 'visibility', showRoute ? 'visible' : 'none');
                }
            }
            
            // Animer le mouvement du téléphone
            function animateMovement() {
                if (animationFrame) cancelAnimationFrame(animationFrame);
                
                let step = 0;
                const animate = () => {
                    if (routeCoordinates.length > 1 && currentIndex < routeCoordinates.length - 1) {
                        const start = routeCoordinates[currentIndex];
                        const end = routeCoordinates[currentIndex + 1];
                        const t = Math.min(1, step / 30);
                        
                        const lng = start.lng + (end.lng - start.lng) * t;
                        const lat = start.lat + (end.lat - start.lat) * t;
                        
                        if (userMarker) {
                            userMarker.setLngLat([lng, lat]);
                        }
                        
                        if (t >= 1) {
                            currentIndex++;
                            step = 0;
                        } else {
                            step++;
                        }
                        
                        animationFrame = requestAnimationFrame(animate);
                    } else {
                        cancelAnimationFrame(animationFrame);
                        animationFrame = null;
                    }
                };
                
                animate();
            }
            
            // Charger les positions depuis le serveur
            async function loadLocations(forceRefresh = false) {
                try {
                    const response = await fetch('/api/locations');
                    const data = await response.json();
                    
                    if (data.length === 0) return;
                    
                    locationsData = data;
                    routeCoordinates = data.map(loc => [loc.longitude, loc.latitude]);
                    
                    // Mettre à jour les statistiques
                    const last = data[data.length - 1];
                    document.getElementById('coords').innerHTML = 
                        \`📍 \${last.latitude.toFixed(6)}, \${last.longitude.toFixed(6)}\`;
                    document.getElementById('points').innerHTML = data.length;
                    if (last.accuracy) document.getElementById('accuracy').innerHTML = Math.round(last.accuracy);
                    
                    // Charger les stats supplémentaires
                    const statsRes = await fetch('/api/stats');
                    const stats = await statsRes.json();
                    document.getElementById('distance').innerHTML = stats.total_distance || 0;
                    if (stats.max_speed) document.getElementById('speed').innerHTML = stats.max_speed;
                    
                    // Créer ou mettre à jour le marqueur
                    if (userMarker) {
                        userMarker.setLngLat([last.longitude, last.latitude]);
                    } else {
                        userMarker = new mapboxgl.Marker({
                            color: '#4ade80',
                            scale: 1.2
                        })
                        .setLngLat([last.longitude, last.latitude])
                        .setPopup(new mapboxgl.Popup({ offset: 25 }).setHTML(\`
                            <strong>📍 Position actuelle</strong><br>
                            Lat: \${last.latitude.toFixed(6)}<br>
                            Lng: \${last.longitude.toFixed(6)}<br>
                            Précision: \${Math.round(last.accuracy)}m<br>
                            Vitesse: \${last.speed_kmh || 0} km/h<br>
                            Altitude: \${Math.round(last.altitude || 0)}m
                        \`))
                        .addTo(map);
                    }
                    
                    // Créer le tracé de l'itinéraire
                    if (routeCoordinates.length > 1) {
                        if (map.getSource('route')) {
                            map.getSource('route').setData({
                                type: 'Feature',
                                geometry: {
                                    type: 'LineString',
                                    coordinates: routeCoordinates
                                }
                            });
                        } else {
                            map.addSource('route', {
                                type: 'geojson',
                                data: {
                                    type: 'Feature',
                                    geometry: {
                                        type: 'LineString',
                                        coordinates: routeCoordinates
                                    }
                                }
                            });
                            
                            routeLayer = 'route';
                            map.addLayer({
                                id: routeLayer,
                                type: 'line',
                                source: 'route',
                                layout: {
                                    'line-join': 'round',
                                    'line-cap': 'round'
                                },
                                paint: {
                                    'line-color': '#4ade80',
                                    'line-width': 4,
                                    'line-opacity': 0.8,
                                    'line-blur': 1
                                }
                            });
                            
                            // Ajouter un effet de glow
                            map.addLayer({
                                id: 'route-glow',
                                type: 'line',
                                source: 'route',
                                layout: {
                                    'line-join': 'round',
                                    'line-cap': 'round'
                                },
                                paint: {
                                    'line-color': '#22c55e',
                                    'line-width': 8,
                                    'line-opacity': 0.3,
                                    'line-blur': 3
                                }
                            });
                        }
                    }
                    
                    // Animation fluide
                    currentIndex = Math.max(0, routeCoordinates.length - 2);
                    animateMovement();
                    
                    // Centrer sur la dernière position si c'est la première fois
                    if (forceRefresh) {
                        map.flyTo({
                            center: [last.longitude, last.latitude],
                            zoom: 16,
                            duration: 1000
                        });
                    }
                    
                } catch (error) {
                    console.error('Erreur:', error);
                }
            }
            
            // Actualisation automatique toutes les 5 secondes
            loadLocations(true);
            setInterval(() => loadLocations(false), 5000);
        </script>
    </body>
    </html>
  `);
});

// Démarrer le serveur
app.listen(port, '0.0.0.0', () => {
  console.log(`\n🚀 Serveur EagleSec démarré`);
  console.log(`📱 Interface: http://localhost:${port}`);
  console.log(`📍 API: http://localhost:${port}/api/location\n`);
  if (!MAPBOX_TOKEN) {
    console.log(`⚠️ ATTENTION: MAPBOX_TOKEN non défini. Configurez-le dans les variables d'environnement.`);
  } else {
    console.log(`🎨 Interface Mapbox activée avec token configuré`);
  }
});