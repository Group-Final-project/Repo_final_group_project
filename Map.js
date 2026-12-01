require([
  "esri/Map",
  "esri/views/MapView",
  "esri/layers/FeatureLayer",
  "esri/layers/GraphicsLayer",
  "esri/Graphic",
  "esri/geometry/geometryEngine",
  "esri/widgets/LayerList"
], function(Map, MapView, FeatureLayer, GraphicsLayer, Graphic, geometryEngine, Layerlist) {

  var map = new Map({
    basemap: "topo-vector"
  });

  var view = new MapView({
    container: "viewDiv",
    map: map,
    center: [-97.6, 30.25],
    zoom: 10
  });

  var CensusTract = new FeatureLayer({
    url: "https://services1.arcgis.com/M68M8H7oABBFs1Pf/arcgis/rest/services/Austin_Census_Tract/FeatureServer/0",
    opacity: 0.5,
    title: "Population"
  });

  var Poverty = new FeatureLayer({
    url: "https://services1.arcgis.com/M68M8H7oABBFs1Pf/arcgis/rest/services/Austin_Census_Tract/FeatureServer/1",
    opacity: 0.5,
    title: "Poverty",
    visible: false
  });

  // 1. GraphicsLayer for the 0.5-mile buffer zones
  var BufferLayer = new GraphicsLayer({
    title: "Bus Stop Buffer (0.5 mi)"
  });

  // Bus stops of Austin metro area
  var BusStop = new FeatureLayer({
    url: "https://services8.arcgis.com/xvsG9Sjv8JeqcA3P/arcgis/rest/services/Capital_Metro_Shapefiles___JANUARY_2025/FeatureServer/0",
    title: "Bus stops",
    definitionExpression: "STOP_TYPE <> 'Rail Station'",
    renderer: {
      type: "simple",
      symbol: {
        type: "simple-marker",
        color: "orange",
        size: 6,
        outline: { color: "red", width: 0.5 }
      }
    }
  });

  // Metro rail stops
  var RailStop = new FeatureLayer({
    url: "https://services8.arcgis.com/xvsG9Sjv8JeqcA3P/arcgis/rest/services/Capital_Metro_Shapefiles___JANUARY_2025/FeatureServer/0",
    title: "Rail Stations",
    definitionExpression: "STOP_TYPE = 'Rail Station'",
    renderer: {
      type: "simple",
      symbol: {
        type: "simple-marker",
        color: "blue",
        size: 7,
        outline: { width: 0.5 }
      }
    }
  });

  // Add BufferLayer underneath BusStop and RailStop so points remain visible on top
  map.addMany([ CensusTract, Poverty, BufferLayer, BusStop, RailStop ]);

  // 2. Cache for pre-calculated buffers (0.25 mi and 0.5 mi)
  var bufferCache = {
    "0.25": null,
    "0.5": null
  };

  var bufferSymbol = {
    type: "simple-fill",
    color: [255, 140, 0, 0.25],
    outline: {
      color: [204, 85, 0, 0.85],
      width: 1.5
    }
  };

  function updateBufferDisplay(distanceStr) {
    var geom = bufferCache[distanceStr];
    if (!geom) return;

    BufferLayer.removeAll();
    BufferLayer.add(new Graphic({
      geometry: geom,
      symbol: bufferSymbol
    }));
    BufferLayer.title = "Bus Stop Buffer (" + distanceStr + " mi)";
  }

  // 3. Build the floating slider UI in the bottom-left corner
  var sliderPanel = document.createElement("div");
  sliderPanel.className = "esri-widget";
  sliderPanel.style.padding = "12px 16px";
  sliderPanel.style.backgroundColor = "white";
  sliderPanel.style.boxShadow = "0 1px 4px rgba(0,0,0,0.25)";
  sliderPanel.style.borderRadius = "4px";
  sliderPanel.style.width = "230px";

  sliderPanel.innerHTML = `
    <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px;">
      Walking Shed Buffer: <span id="bufferValueLabel" style="color: #cc5500;">Loading...</span>
    </div>
    <input type="range" id="bufferSlider" min="0.25" max="0.5" step="0.25" value="0.5" disabled
           style="width: 100%; cursor: pointer;">
    <div style="display: flex; justify-content: space-between; font-size: 11px; color: #6e6e6e; margin-top: 4px;">
      <span>0.25 mi</span>
      <span>0.50 mi</span>
    </div>
  `;

  view.ui.add(sliderPanel, "bottom-left");

  var sliderInput = sliderPanel.querySelector("#bufferSlider");
  var valueLabel = sliderPanel.querySelector("#bufferValueLabel");

  sliderInput.addEventListener("input", function(e) {
    var val = parseFloat(e.target.value).toString();
    valueLabel.textContent = val + " miles";
    updateBufferDisplay(val);
  });

  // 4. Query all bus stops (bypassing the 2,000-record server cap) and compute buffers
  async function generateBusBuffers() {
    try {
      await BusStop.load();
      var allGeometries = [];
      var start = 0;
      var pageSize = 2000;
      var hasMore = true;

      while (hasMore) {
        var query = BusStop.createQuery();
        query.where = "STOP_TYPE <> 'Rail Station'";
        query.returnGeometry = true;
        query.outFields = [];
        query.start = start;
        query.num = pageSize;

        var results = await BusStop.queryFeatures(query);
        results.features.forEach(function(feature) {
          if (feature.geometry) {
            allGeometries.push(feature.geometry);
          }
        });

        if (results.features.length < pageSize) {
          hasMore = false;
        } else {
          start += pageSize;
        }
      }

      bufferCache["0.25"] = geometryEngine.geodesicBuffer(allGeometries, 0.25, "miles", true);
      bufferCache["0.5"] = geometryEngine.geodesicBuffer(allGeometries, 0.5, "miles", true);

      sliderInput.disabled = false;
      valueLabel.textContent = "0.5 miles";
      updateBufferDisplay("0.5");
    } catch (error) {
      console.error("Buffer error:", error);
      valueLabel.textContent = "Error loading";
    }
  }

  generateBusBuffers();

  var layerlist = new Layerlist({
    view: view,
    listItemCreatedFunction: function(event) {
      var item = event.item;
      if (item.layer.type !== "graphics") {
        item.panel = {
          content: "legend",
          open: false
        };
      }
    }
  });

  view.ui.add(layerlist, { position: "top-right" });
});
