import React, { useEffect, useState } from 'react';
import {
  Check,
  FolderPlus,
  GitMerge,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../lib/store';
import {
  AppSettingsSchema,
  AttributeDataType,
  Brand,
  Category,
  Channel,
  ChannelType,
  Location,
  LocationType,
  isReadOnlyRole,
} from '../lib/types';

type ConfigTab =
  | 'brands'
  | 'categories'
  | 'channels'
  | 'locations'
  | 'attributes'
  | 'settings';

export const ConfigurationView: React.FC = () => {
  const {
    state,
    currentRole,
    saveBrand,
    deleteBrand,
    approveSuggestedBrand,
    mergeSuggestedBrand,
    saveCategory,
    deleteCategory,
    saveChannel,
    deleteChannel,
    saveLocation,
    deleteLocation,
    saveAttribute,
    deleteAttribute,
    updateSettings,
    clearBusinessData,
    pushToast,
  } = useWorkspace();

  const isReadOnly = isReadOnlyRole(currentRole);
  const [activeTab, setActiveTab] = useState<ConfigTab>('brands');

  // Brand form state
  const [brandName, setBrandName] = useState('');
  const [brandAliases, setBrandAliases] = useState('');
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});

  // Category form state
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState<string>('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Channel form state
  const [chCode, setChCode] = useState('');
  const [chName, setChName] = useState('');
  const [chType, setChType] = useState<ChannelType>('marketplace');
  const [chIdField, setChIdField] = useState('TSIN');
  const [chComm, setChComm] = useState('12');
  const [chFulfFee, setChFulfFee] = useState('35');
  const [chActiveStatuses, setChActiveStatuses] = useState('Active, Buyable');
  const [chExportCols, setChExportCols] = useState('SKU, Title, Price, Qty');

  // Location form state
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locType, setLocType] = useState<LocationType>('channel-DC');
  const [locParentChannel, setLocParentChannel] = useState('');
  const [locDemandShare, setLocDemandShare] = useState('0');

  // Custom attribute form state
  const [attrKey, setAttrKey] = useState('');
  const [attrLabel, setAttrLabel] = useState('');
  const [attrType, setAttrType] = useState<AttributeDataType>('text');
  const [attrOptions, setAttrOptions] = useState('');
  const [attrCategory, setAttrCategory] = useState('');

  // Operational settings draft
  const [settingsDraft, setSettingsDraft] = useState(state.settings);

  useEffect(() => {
    setSettingsDraft(state.settings);
  }, [state.settings]);

  const approvedBrands = state.brands.filter((b) => b.approvalStatus === 'approved');
  const suggestedBrands = state.brands.filter((b) => b.approvalStatus === 'suggested');

  const handleAddBrand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) return;
    const aliases = brandAliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const newBrand: Brand = {
      id: `brand-${Date.now()}`,
      name: brandName.trim(),
      aliases,
      active: true,
      approvalStatus: 'approved',
      mergedIntoId: null,
    };
    saveBrand(newBrand);
    setBrandName('');
    setBrandAliases('');
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const newCat: Category = {
      id: `cat-${Date.now()}`,
      name: catName.trim(),
      parentId: catParentId || null,
      source: 'manual',
    };
    saveCategory(newCat);
    setCatName('');
    setCatParentId('');
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chCode.trim() || !chName.trim()) return;
    const newCh: Channel = {
      id: `ch-${Date.now()}`,
      code: chCode.trim().toUpperCase(),
      name: chName.trim(),
      type: chType,
      idFieldName: chIdField.trim() || 'SKU',
      commissionPct: Number(chComm) || 0,
      feeModel: {
        fulfilmentFeePerUnit: Number(chFulfFee) || 0,
        paymentGatewayPct: 0,
        storageFeeMonthly: 0,
        notes: 'Configured via UI',
      },
      activeStatuses: chActiveStatuses
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      exportColumns: chExportCols
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      active: true,
    };
    saveChannel(newCh);
    setChCode('');
    setChName('');
  };

  const handleAddLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!locCode.trim() || !locName.trim()) return;
    const newLoc: Location = {
      id: `loc-${Date.now()}`,
      code: locCode.trim().toUpperCase(),
      name: locName.trim(),
      type: locType,
      parentChannelId: locParentChannel || null,
      demandSharePct: Math.max(0, Math.min(100, Number(locDemandShare) || 0)),
      active: true,
    };
    saveLocation(newLoc);
    setLocCode('');
    setLocName('');
    setLocDemandShare('0');
  };

  const handleAddAttribute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!attrKey.trim() || !attrLabel.trim()) return;
    const cleanKey = attrKey
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
    saveAttribute({
      id: `attr-${Date.now()}`,
      key: cleanKey,
      label: attrLabel.trim(),
      dataType: attrType,
      options:
        attrType === 'select'
          ? attrOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      categoryId: attrCategory || null,
      required: false,
    });
    setAttrKey('');
    setAttrLabel('');
    setAttrOptions('');
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = AppSettingsSchema.safeParse(settingsDraft);
    if (!parsed.success) {
      pushToast({
        title: 'Invalid settings value',
        description: parsed.error.issues[0]?.message,
        variant: 'error',
      });
      return;
    }
    updateSettings(parsed.data);
  };

  const tabs: Array<{ id: ConfigTab; label: string; count?: number }> = [
    { id: 'brands', label: 'Brands & Aliases', count: state.brands.length },
    { id: 'categories', label: 'Categories', count: state.categories.length },
    { id: 'channels', label: 'Sales Channels', count: state.channels.length },
    { id: 'locations', label: 'Stock Locations', count: state.locations.length },
    { id: 'attributes', label: 'Custom Attributes', count: state.attributes.length },
    { id: 'settings', label: 'Operational Settings' },
  ];

  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Workspace Configuration
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            All brands, categories, channels, locations, attributes, and operational thresholds are user-managed data.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void clearBusinessData()}
          disabled={isReadOnly}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Clear Business Data
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && (
              <span className="ml-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {isReadOnly && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg text-xs text-amber-800 dark:text-amber-300">
          Read Only role is active — switch role to Platform Owner, Business Owner, or Manager in the top bar to modify configuration.
        </div>
      )}

      {/* TAB 1: BRANDS & ALIASES */}
      {activeTab === 'brands' && (
        <div className="space-y-6">
          {suggestedBrands.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Auto-Suggested Brands Pending Review ({suggestedBrands.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Discovered during spreadsheet imports. Approve as a new brand or merge into an existing brand as an alias.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {suggestedBrands.map((sb) => (
                  <div
                    key={sb.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        {sb.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Source: {sb.discoveredInFile || 'File import'} · Aliases: {sb.aliases.join(', ') || 'None'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => approveSuggestedBrand(sb.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve New
                      </button>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Merge ${sb.name} into`}
                          value={mergeTargets[sb.id] || approvedBrands[0]?.id || ''}
                          onChange={(e) =>
                            setMergeTargets((m) => ({ ...m, [sb.id]: e.target.value }))
                          }
                          className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                        >
                          {approvedBrands.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={isReadOnly || approvedBrands.length === 0}
                          onClick={() =>
                            mergeSuggestedBrand(
                              sb.id,
                              mergeTargets[sb.id] || approvedBrands[0]?.id
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md disabled:opacity-50 whitespace-nowrap"
                        >
                          <GitMerge className="w-3.5 h-3.5" />
                          Merge Alias
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <form
              onSubmit={handleAddBrand}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Add Brand
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Canonical Brand Name
                </label>
                <input
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Brand Name"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Aliases (comma-separated)
                </label>
                <input
                  type="text"
                  value={brandAliases}
                  onChange={(e) => setBrandAliases(e.target.value)}
                  placeholder="e.g. BRAND ALIAS, Brand Alias"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={isReadOnly}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Save Brand
              </button>
            </form>

            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Brand</th>
                    <th className="px-4 py-2.5 font-semibold">Resolved Aliases</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {approvedBrands.map((brand) => (
                    <tr key={brand.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {brand.name}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {brand.aliases.length > 0 ? brand.aliases.join(' · ') : 'None'}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => saveBrand({ ...brand, active: !brand.active })}
                          className={`font-medium ${
                            brand.active
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {brand.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => deleteBrand(brand.id)}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                          aria-label={`Delete ${brand.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CATEGORIES */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleAddCategory}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Add Category Node
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Category Name
              </label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Coffee & Espresso"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Parent Category (optional)
              </label>
              <select
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="">Top-Level Category</option>
                {state.categories
                  .filter((c) => !c.parentId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={isReadOnly}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
            >
              <FolderPlus className="w-4 h-4" />
              Save Category
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Hierarchical Category Tree
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.categories
                .filter((c) => !c.parentId)
                .map((root) => {
                  const children = state.categories.filter((c) => c.parentId === root.id);
                  return (
                    <div key={root.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        {editingCatId === root.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              className="px-2 py-1 text-sm border border-slate-300 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-950"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                saveCategory({ ...root, name: editingCatName });
                                setEditingCatId(null);
                              }}
                              className="text-xs font-medium text-blue-600"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {root.name}
                            </span>
                            <span className="text-xs text-slate-400">
                              · {root.source === 'import' ? 'Auto-detected' : 'Manual'}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => {
                              setEditingCatId(root.id);
                              setEditingCatName(root.name);
                            }}
                            className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => deleteCategory(root.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label={`Delete ${root.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {children.length > 0 && (
                        <div className="pl-5 space-y-1.5 border-l border-slate-200 dark:border-slate-800 ml-1">
                          {children.map((child) => (
                            <div
                              key={child.id}
                              className="flex items-center justify-between text-xs py-1"
                            >
                              <span className="text-slate-700 dark:text-slate-300">
                                {child.name}
                              </span>
                              <button
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => deleteCategory(child.id)}
                                className="text-slate-400 hover:text-red-600"
                                aria-label={`Delete ${child.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CHANNELS */}
      {activeTab === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleAddChannel}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Add Sales Channel
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Code
                </label>
                <input
                  type="text"
                  required
                  value={chCode}
                  onChange={(e) => setChCode(e.target.value)}
                  placeholder="MKT-C"
                  className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Type
                </label>
                <select
                  value={chType}
                  onChange={(e) => setChType(e.target.value as ChannelType)}
                  className="w-full px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="marketplace">Marketplace</option>
                  <option value="retail">Retail</option>
                  <option value="own-store">Own Store</option>
                  <option value="international">International</option>
                  <option value="cash/other">Cash / Other</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Channel Name
              </label>
              <input
                type="text"
                required
                value={chName}
                onChange={(e) => setChName(e.target.value)}
                placeholder="e.g. Regional Marketplace C"
                className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  ID Field
                </label>
                <input
                  type="text"
                  value={chIdField}
                  onChange={(e) => setChIdField(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Comm %
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={chComm}
                  onChange={(e) => setChComm(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Fulf Fee (R)
                </label>
                <input
                  type="number"
                  step="1"
                  value={chFulfFee}
                  onChange={(e) => setChFulfFee(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Active Status Values (comma-separated)
              </label>
              <input
                type="text"
                value={chActiveStatuses}
                onChange={(e) => setChActiveStatuses(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Upload Export Columns
              </label>
              <input
                type="text"
                value={chExportCols}
                onChange={(e) => setChExportCols(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <button
              type="submit"
              disabled={isReadOnly}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Save Channel
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Code</th>
                  <th className="px-4 py-2.5 font-semibold">Name</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">ID Field</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Comm %</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Fulf / Unit</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.channels.map((ch) => (
                  <tr key={ch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">{ch.code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                      <div>{ch.name}</div>
                      <div className="text-[11px] text-slate-400">
                        Export: {ch.exportColumns.join(', ')}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                      {ch.type}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">{ch.idFieldName}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-right tabular-nums">
                      {ch.commissionPct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-right tabular-nums">
                      R {ch.feeModel.fulfilmentFeePerUnit}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => deleteChannel(ch.id)}
                        className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                        aria-label={`Delete ${ch.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: LOCATIONS */}
      {activeTab === 'locations' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleAddLocation}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Add Stock Location / DC
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Location Code
              </label>
              <input
                type="text"
                required
                value={locCode}
                onChange={(e) => setLocCode(e.target.value)}
                placeholder="CPT-WH2"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Location Name
              </label>
              <input
                type="text"
                required
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                placeholder="Cape Town Overflow Hub"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Location Type
              </label>
              <select
                value={locType}
                onChange={(e) => setLocType(e.target.value as LocationType)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="own-warehouse">Own Warehouse</option>
                <option value="channel-DC">Channel DC</option>
                <option value="FBA/FBM">FBA / FBM</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Parent Channel (for Channel DCs)
              </label>
              <select
                value={locParentChannel}
                onChange={(e) => setLocParentChannel(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="">None (Supplier Owned)</option>
                {state.channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                DC Demand Share (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={locDemandShare}
                onChange={(e) => setLocDemandShare(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <button
              type="submit"
              disabled={isReadOnly}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Save Location
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Code</th>
                  <th className="px-4 py-2.5 font-semibold">Location Name</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Parent Channel</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Demand %</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.locations.map((loc) => {
                  const parentCh = state.channels.find((c) => c.id === loc.parentChannelId);
                  return (
                    <tr key={loc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold">{loc.code}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {loc.name}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                        {loc.type}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {parentCh ? parentCh.name : 'Supplier Warehouse'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-right tabular-nums">
                        {loc.type === 'own-warehouse' ? '—' : `${loc.demandSharePct}%`}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => deleteLocation(loc.id)}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                          aria-label={`Delete ${loc.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: CUSTOM ATTRIBUTES */}
      {activeTab === 'attributes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleAddAttribute}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Define Custom Attribute
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored in Product JSON attributes so appliances, bins, cables, and cleaning lines remain flexible.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Attribute Label
              </label>
              <input
                type="text"
                required
                value={attrLabel}
                onChange={(e) => setAttrLabel(e.target.value)}
                placeholder="e.g. Cable Length (m)"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                JSON Key (snake_case)
              </label>
              <input
                type="text"
                required
                value={attrKey}
                onChange={(e) => setAttrKey(e.target.value)}
                placeholder="e.g. cable_length_m"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Data Type
                </label>
                <select
                  value={attrType}
                  onChange={(e) => setAttrType(e.target.value as AttributeDataType)}
                  className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="boolean">Boolean</option>
                  <option value="select">Select List</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Scope Category
                </label>
                <select
                  value={attrCategory}
                  onChange={(e) => setAttrCategory(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="">All Categories</option>
                  {state.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {attrType === 'select' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Options (comma-separated)
                </label>
                <input
                  type="text"
                  value={attrOptions}
                  onChange={(e) => setAttrOptions(e.target.value)}
                  placeholder="12, 24, 36"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={isReadOnly}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Save Attribute Definition
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Label</th>
                  <th className="px-4 py-2.5 font-semibold">JSON Key</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Category Scope</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.attributes.map((attr) => {
                  const cat = state.categories.find((c) => c.id === attr.categoryId);
                  return (
                    <tr key={attr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {attr.label}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {attr.key}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {attr.dataType}
                        {attr.options.length > 0 && ` (${attr.options.join(', ')})`}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {cat ? cat.name : 'Global'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => deleteAttribute(attr.id)}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                          aria-label={`Delete ${attr.label}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: OPERATIONAL SETTINGS */}
      {activeTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 max-w-3xl space-y-6"
        >
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Fiscal Calendar, Tax & Replenishment Thresholds
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Changes apply immediately across Executive Overview, Stock Cover, Replenishment, and Margin alerts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Fiscal Year Start Month
              </label>
              <select
                value={settingsDraft.fiscalYearStartMonth}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    fiscalYearStartMonth: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                {months.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m} (Month {idx + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                VAT Rate (%)
              </label>
              <input
                type="number"
                step="0.5"
                value={Number((settingsDraft.vatRate * 100).toFixed(2))}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    vatRate: Number(e.target.value) / 100,
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Sales Velocity Window (Days)
              </label>
              <select
                value={settingsDraft.salesWindowDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    salesWindowDays: Number(e.target.value) as 30 | 60 | 90,
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value={30}>30 days</option>
                <option value={60}>60 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Target Cover Days
              </label>
              <input
                type="number"
                value={settingsDraft.targetCoverDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    targetCoverDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Replenish Trigger Days
              </label>
              <input
                type="number"
                value={settingsDraft.replenishTriggerDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    replenishTriggerDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Hard Cover Cap Days
              </label>
              <input
                type="number"
                value={settingsDraft.hardCoverCapDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    hardCoverCapDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Default Lead Time (Days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={settingsDraft.defaultLeadTimeDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    defaultLeadTimeDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Safety Stock Buffer (Days)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={settingsDraft.safetyStockDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    safetyStockDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Low-Cover Alert Threshold (Days)
              </label>
              <input
                type="number"
                value={settingsDraft.lowCoverAlertDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    lowCoverAlertDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Margin Warning Threshold (%)
              </label>
              <input
                type="number"
                step="0.5"
                value={settingsDraft.marginWarningPct}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    marginWarningPct: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Stale Feed Warning Threshold (Days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={settingsDraft.staleSourceThresholdDays}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    staleSourceThresholdDays: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Excluded Revenue Statuses
              </label>
              <input
                type="text"
                value={settingsDraft.excludedSaleStatuses.join(', ')}
                onChange={(e) =>
                  setSettingsDraft((s) => ({
                    ...s,
                    excludedSaleStatuses: e.target.value
                      .split(',')
                      .map((v) => v.trim())
                      .filter(Boolean),
                  }))
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={isReadOnly}
              className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
            >
              Save Operational Settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
