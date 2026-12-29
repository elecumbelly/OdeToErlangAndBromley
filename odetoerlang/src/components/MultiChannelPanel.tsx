import { useState } from 'react';
import { calculateStaffingMetrics } from '../lib/calculations/erlangC';
import { effectiveAHTForConcurrency } from '../lib/calculations/erlangEngine';
import { useCalculatorStore } from '../store/calculatorStore';
import { NumberInput } from './ui/NumberInput';

interface Channel {
  id: string;
  name: string;
  type: 'voice' | 'email' | 'chat' | 'social' | 'video' | 'custom';
  volume: number;
  aht: number;
  targetSL: number;
  threshold: number;
  concurrent: number; // For chat/email - number of contacts agent can handle simultaneously
  icon: string;
}

const DEFAULT_CHANNELS: Channel[] = [
  { id: '1', name: 'Voice Calls', type: 'voice', volume: 100, aht: 240, targetSL: 80, threshold: 20,   concurrent: 1, icon: '📞' },
  { id: '2', name: 'Live Chat',   type: 'chat',  volume: 50,  aht: 180, targetSL: 85, threshold: 60,   concurrent: 3, icon: '💬' },
  { id: '3', name: 'Email',       type: 'email', volume: 30,  aht: 300, targetSL: 90, threshold: 3600, concurrent: 5, icon: '📧' },
];

// Pooling efficiency multiplier — at 100% blending, dedicated FTE drops by
// ~15% in line with typical observed savings (10–20%) when agents handle
// multiple channels.
const POOLING_EFFICIENCY_FACTOR = 0.15;

export default function MultiChannelPanel() {
  const { inputs, setInput } = useCalculatorStore();
  const [channels, setChannels] = useState<Channel[]>(DEFAULT_CHANNELS);

  const [blendingPercent, setBlendingPercent] = useState(60);
  const intervalMinutes = inputs.intervalMinutes;
  const shrinkage = inputs.shrinkagePercent;
  const maxOccupancy = inputs.maxOccupancy;

  const addChannel = () => {
    const newChannel: Channel = {
      id: Date.now().toString(),
      name: 'New Channel',
      type: 'custom',
      volume: 0,
      aht: inputs.aht,
      targetSL: inputs.targetSLPercent,
      threshold: inputs.thresholdSeconds,
      concurrent: 1,
      icon: '📱'
    };
    setChannels([...channels, newChannel]);
  };

  const updateChannel = (id: string, updates: Partial<Channel>) => {
    setChannels(channels.map(ch => ch.id === id ? { ...ch, ...updates } : ch));
  };

  const removeChannel = (id: string) => {
    setChannels(channels.filter(ch => ch.id !== id));
  };

  // Adjust each channel's AHT for concurrency using the engine's overhead
  // curve (chat/email at c > 1 pays a context-switching cost). The old
  // behaviour was a linear divide (channel.aht / channel.concurrent).
  const channelResults = channels.map(channel => {
    const effectiveAHT = effectiveAHTForConcurrency(channel.aht, channel.concurrent);
    const result = calculateStaffingMetrics({
      volume: channel.volume,
      aht: effectiveAHT,
      intervalSeconds: intervalMinutes * 60,
      targetSL: channel.targetSL / 100,
      thresholdSeconds: channel.threshold,
      shrinkagePercent: shrinkage / 100,
      maxOccupancy: maxOccupancy / 100,
    });
    return { channel, ...result };
  });

  const totalFTEDedicated = channelResults.reduce((sum, r) => sum + r.totalFTE, 0);
  const blendingFraction = blendingPercent / 100;
  const totalFTEBlended = totalFTEDedicated * (1 - blendingFraction * POOLING_EFFICIENCY_FACTOR);

  return (
    <div className="space-y-6">
      {/* Global Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Multi-Channel Configuration</h3>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
          <div>
            <label htmlFor="mc-interval-min" className="block text-sm font-medium text-gray-700 mb-1">
              Interval (min)
            </label>
            <NumberInput
              id="mc-interval-min"
              value={intervalMinutes}
              onChange={(e) => setInput('intervalMinutes', Number(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div>
            <label htmlFor="mc-shrinkage" className="block text-sm font-medium text-gray-700 mb-1">
              Shrinkage (%)
            </label>
            <NumberInput
              id="mc-shrinkage"
              value={shrinkage}
              onChange={(e) => setInput('shrinkagePercent', Number(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div>
            <label htmlFor="mc-max-occupancy" className="block text-sm font-medium text-gray-700 mb-1">
              Max Occupancy (%)
            </label>
            <NumberInput
              id="mc-max-occupancy"
              value={maxOccupancy}
              onChange={(e) => setInput('maxOccupancy', Number(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div>
            <label htmlFor="mc-blending" className="block text-sm font-medium text-gray-700 mb-1">
              Blending (%)
            </label>
            <NumberInput
              id="mc-blending"
              value={blendingPercent}
              onChange={(e) => setBlendingPercent(Number(e.target.value))}
              min="0"
              max="100"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
            />
          </div>
        </div>

        <button
          onClick={addChannel}
          className="w-full md:w-auto px-4 py-2 bg-cyan text-bg-base rounded-lg hover:bg-cyan/90 transition-colors"
        >
          + Add Channel
        </button>
      </div>

      {/* Channel Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {channels.map(channel => {
          const result = channelResults.find(r => r.channel.id === channel.id);

          return (
            <div key={channel.id} className="bg-white text-gray-900 rounded-lg shadow p-6">
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center space-x-2">
                  <span className="text-2xl">{channel.icon}</span>
                  <input
                    type="text"
                    value={channel.name}
                    onChange={(e) => updateChannel(channel.id, { name: e.target.value })}
                    className="text-lg font-semibold text-text-primary border-b border-transparent hover:border-gray-300 focus:border-primary-500 outline-none"
                  />
                </div>
                <button
                  onClick={() => removeChannel(channel.id)}
                  className="text-gray-400 hover:text-red-500 transition-colors"
                >
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label htmlFor={`channel-${channel.id}-volume`} className="block text-xs font-medium text-gray-600 mb-1">Volume</label>
                  <NumberInput
                    id={`channel-${channel.id}-volume`}
                    value={channel.volume}
                    onChange={(e) => updateChannel(channel.id, { volume: Number(e.target.value) })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label htmlFor={`channel-${channel.id}-aht`} className="block text-xs font-medium text-gray-600 mb-1">AHT (sec)</label>
                  <NumberInput
                    id={`channel-${channel.id}-aht`}
                    value={channel.aht}
                    onChange={(e) => updateChannel(channel.id, { aht: Number(e.target.value) })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label htmlFor={`channel-${channel.id}-sl`} className="block text-xs font-medium text-gray-600 mb-1">Target SL (%)</label>
                  <NumberInput
                    id={`channel-${channel.id}-sl`}
                    value={channel.targetSL}
                    onChange={(e) => updateChannel(channel.id, { targetSL: Number(e.target.value) })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label htmlFor={`channel-${channel.id}-threshold`} className="block text-xs font-medium text-gray-600 mb-1">Threshold (sec)</label>
                  <NumberInput
                    id={`channel-${channel.id}-threshold`}
                    value={channel.threshold}
                    onChange={(e) => updateChannel(channel.id, { threshold: Number(e.target.value) })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor={`channel-${channel.id}-concurrent`} className="block text-xs font-medium text-gray-600 mb-1">
                    Concurrent Contacts (chat/email)
                  </label>
                  <NumberInput
                    id={`channel-${channel.id}-concurrent`}
                    value={channel.concurrent}
                    onChange={(e) => updateChannel(channel.id, { concurrent: Number(e.target.value) })}
                    min="1"
                    max="10"
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus:ring-1 focus:ring-primary-500"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Number of {channel.name} contacts an agent can handle simultaneously
                  </p>
                </div>
              </div>

              {result && (
                <div className="border-t pt-4 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Required Agents:</span>
                    <span className="font-semibold">{result.requiredAgents}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Total FTE:</span>
                    <span className="font-semibold">{result.totalFTE.toFixed(1)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Service Level:</span>
                    <span className={`font-semibold ${result.serviceLevel >= channel.targetSL / 100 ? 'text-green-600' : 'text-red-600'}`}>
                      {(result.serviceLevel * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Occupancy:</span>
                    <span className="font-semibold">{(result.occupancy * 100).toFixed(1)}%</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Summary Panel */}
      <div className="bg-gradient-to-r from-white to-blue-50 rounded-lg shadow p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Staffing Summary</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <p className="text-sm text-gray-600 mb-1">Dedicated Model</p>
            <p className="text-3xl font-bold text-gray-900">{totalFTEDedicated.toFixed(1)}</p>
            <p className="text-xs text-gray-500 mt-1">FTE (separate teams per channel)</p>
          </div>

          <div>
            <p className="text-sm text-gray-600 mb-1">Blended Model ({blendingPercent}%)</p>
            <p className="text-3xl font-bold text-blue-600">{totalFTEBlended.toFixed(1)}</p>
            <p className="text-xs text-gray-500 mt-1">FTE (multi-skilled agents)</p>
          </div>

          <div>
            <p className="text-sm text-gray-600 mb-1">Efficiency Gain</p>
            <p className="text-3xl font-bold text-green-600">
              {((totalFTEDedicated - totalFTEBlended) / totalFTEDedicated * 100).toFixed(1)}%
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Save {(totalFTEDedicated - totalFTEBlended).toFixed(1)} FTE
            </p>
          </div>
        </div>

        <div className="mt-4 p-4 bg-white rounded-lg">
          <p className="text-sm text-gray-700">
            <strong>Blending Explanation:</strong> Multi-skilled agents can handle {blendingPercent}% of all channel types.
            This creates pooling efficiency - when one channel is quiet, agents help on busier channels.
            Typical efficiency gains: 10-20% FTE reduction vs dedicated teams.
          </p>
        </div>
      </div>
    </div>
  );
}
