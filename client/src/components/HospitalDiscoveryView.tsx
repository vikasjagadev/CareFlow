import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Building2, Clock, Map as MapIcon, MapPin, Search } from 'lucide-react';
import { api } from '../api';
import type { HospitalNode } from '../types';

interface Props {
  initialHospitals: HospitalNode[];
  onNotify: (msg: string) => void;
}

export function HospitalDiscoveryView({ initialHospitals, onNotify }: Props) {
  const [hospitals, setHospitals] = useState<HospitalNode[]>(initialHospitals);
  const [specialty, setSpecialty] = useState('ALL');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [maxDistanceKm, setMaxDistanceKm] = useState(15);
  const [sortBy, setSortBy] = useState<'lowest_wait' | 'earliest_slot' | 'distance'>('lowest_wait');
  const [viewMode, setViewMode] = useState<'cards' | 'map'>('cards');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .discoverHospitals({ specialty, location, date, maxDistanceKm, sortBy })
        .then((res) => setHospitals(res.hospitals))
        .catch((err) =>
          setError(err instanceof Error ? err.message : 'Unable to load hospital availability.')
        )
        .finally(() => setLoading(false));
    }, 150);
    return () => clearTimeout(timer);
  }, [specialty, location, date, maxDistanceKm, sortBy]);

  useEffect(() => {
    if (viewMode !== 'map' || !mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current).setView([37.782, -122.415], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    // Remove existing circle markers
    map.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker) map.removeLayer(layer);
    });

    for (const h of hospitals) {
      const lat = h.lat ?? 37.7749;
      const lng = h.lng ?? -122.4194;
      const marker = L.circleMarker([lat, lng], {
        radius: h.is_pilot ? 11 : 9,
        color: h.is_pilot ? '#22d3ee' : '#34d399',
        fillColor: h.is_pilot ? '#06b6d4' : '#10b981',
        fillOpacity: 0.85,
        weight: 2,
      }).addTo(map);

      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;">
          <strong>${h.name}</strong><br/>
          Wait: <b>~${h.avg_wait_mins} min</b> • ${h.open_slots_today} slots<br/>
          Distance: ${h.distance_km} km
        </div>`
      );
    }

    return () => {
      if (viewMode !== 'map' && mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [viewMode, hospitals]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  return (
    <div className="space-y-5">
      {/* Search & Filters */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Multi-Hospital Availability Discovery
              </h2>
              <p className="text-xs text-slate-400">
                Search by specialty, location, date, and distance — sorted by lowest wait or earliest slot
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`rounded-md px-3 py-1 font-medium ${
                viewMode === 'cards' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
              }`}
            >
              Hospital Cards ({hospitals.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium ${
                viewMode === 'map' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Map View
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Specialty</label>
            <select
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="ALL">All Specialties</option>
              <option value="Primary Care">Primary Care</option>
              <option value="Cardiology">Cardiology</option>
              <option value="Pediatrics">Pediatrics</option>
              <option value="Diagnostics">Diagnostics</option>
              <option value="Orthopedics">Orthopedics</option>
              <option value="Urgent Walk-In">Urgent Walk-In</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Location / Name</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., Midtown, Riverside..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 flex justify-between text-[11px] font-medium text-slate-400">
              <span>Max Distance</span>
              <span className="font-mono text-cyan-300">{maxDistanceKm} km</span>
            </label>
            <input
              type="range"
              min={1}
              max={25}
              value={maxDistanceKm}
              onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
              className="mt-1.5 w-full accent-cyan-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Sort By</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'lowest_wait' | 'earliest_slot' | 'distance')}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="lowest_wait">Lowest Wait Time</option>
              <option value="earliest_slot">Earliest Available Slot</option>
              <option value="distance">Nearest Distance</option>
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div role="status" className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-300">
          Searching nearby clinics and live wait times...
        </div>
      ) : viewMode === 'map' ? (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
          <div ref={mapContainerRef} className="h-[420px] w-full" />
        </div>
      ) : hospitals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-300">
          No hospitals match your specialty, location, or distance filters. Try increasing the max distance slider.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {hospitals.map((h) => (
            <div
              key={h.id}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                h.is_pilot
                  ? 'border-cyan-500/40 bg-cyan-950/20'
                  : 'border-slate-800 bg-slate-900/70'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{h.name}</h3>
                  {h.is_pilot && (
                    <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                      PILOT
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <MapPin className="h-3.5 w-3.5 text-slate-500" />
                  <span>{h.location || 'Metro'}</span>
                  <span>• {h.distance_km === 0 ? 'On-site' : `${h.distance_km} km`}</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 font-mono text-xs">
                  <div>
                    <div className="text-[10px] text-slate-400">Live Wait Time</div>
                    <div className="font-semibold text-emerald-300">~{h.avg_wait_mins} min</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Next Availability</div>
                    <div className="flex items-center gap-1 font-semibold text-cyan-300">
                      <Clock className="h-3 w-3" />
                      {h.next_available_slot
                        ? new Date(h.next_available_slot).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Today'}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {h.specialties.map((sp) => (
                    <span
                      key={sp}
                      className="rounded bg-slate-800/90 px-2 py-0.5 text-[11px] text-slate-300"
                    >
                      {sp}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onNotify(
                    `Selected ${h.name} (~${h.avg_wait_mins}m wait, ${h.open_slots_today} slots open).`
                  )
                }
                className="mt-4 w-full rounded-lg bg-cyan-500/15 py-2 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500 hover:text-slate-950"
              >
                Book / Route to Facility ({h.open_slots_today} open)
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
