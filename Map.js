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

  var Poverty = new FeatureLayer({
    url: "https://services1.arcgis.com/M68M8H7oABBFs1Pf/arcgis/rest/services/Austin_Census_Tract/FeatureServer/1",
    opacity: 0.5,
    title: "Poverty",
    visible: false,
    outFields: ["geoid", "Geographic_Area_Name", "Estimate__Percent_below_poverty_level__UNRELATED_INDIVIDUALS_FOR"],
    popupTemplate: {
      title: "{Geographic_Area_Name}",
      content: [
        {
          type: "fields",
          fieldInfos: [
            {
              fieldName: "Estimate__Percent_below_poverty_level__UNRELATED_INDIVIDUALS_FOR",
              label: "Poverty Rate (%)",
              format: { digitSeparator: true, places: 1 }
            }
          ]
        }
      ]
    }
  });

  var CensusTract = new FeatureLayer({
    url: "https://services1.arcgis.com/M68M8H7oABBFs1Pf/arcgis/rest/services/Austin_Census_Tract/FeatureServer/0",
    opacity: 0.5,
    title: "Population",
    outFields: ["geoid", "Geographic_Area_Name", "Estimate__Total__Total_population"],
    popupTemplate: {
      title: "{Geographic_Area_Name}",
      content: async function(feature) {
        var attrs = feature.graphic.attributes;
        var pop = attrs.Estimate__Total__Total_population != null
          ? attrs.Estimate__Total__Total_population.toLocaleString()
          : "N/A";

        // Look up the matching tract in the Poverty layer by geoid
        var povertyRate = "N/A";
        try {
          var povQuery = Poverty.createQuery();
          povQuery.where = "geoid = '" + attrs.geoid + "'";
          povQuery.outFields = ["Estimate__Percent_below_poverty_level__UNRELATED_INDIVIDUALS_FOR"];
          povQuery.returnGeometry = false;

          var povResult = await Poverty.queryFeatures(povQuery);
          if (povResult.features.length > 0) {
            var rate = povResult.features[0].attributes.Estimate__Percent_below_poverty_level__UNRELATED_INDIVIDUALS_FOR;
            if (rate != null) {
              povertyRate = rate.toFixed(1) + "%";
            }
          }
        } catch (err) {
          console.error("Error fetching poverty rate:", err);
        }
        //added the bus stop and railstop data to show on clicked tract
        var tract = feature.graphic.geometry;
        var busCount = await BusStop.queryFeatureCount({ geometry: tract, where: "STOP_TYPE <> 'Rail Station'"});
        var railCount = await RailStop.queryFeatureCount({ geometry: tract, where: "STOP_TYPE = 'Rail Station'"});
        return `
          <div style="font-size: 13px; line-height: 1.6;">
            <strong>Total Population:</strong> ${pop}<br/>
            <strong>Poverty Rate:</strong> ${povertyRate}<br/>
            <strong>Bus Stops:</strong> ${busCount}<br/>
            <strong>Rail Stations:</strong> ${railCount}
          </div>
        `;
      }
    }
  });

  var BufferLayer = new GraphicsLayer({
    title: "Bus Stop Buffer (0.5 mi)",
    opacity: 0.35
  });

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

  map.addMany([ CensusTract, Poverty, BufferLayer, BusStop, RailStop ]);

  var bufferCache = {
    "0.25": [],
    "0.5": []
  };

  var bufferSymbol = {
    type: "simple-fill",
    color: "orange",
    outline: {
      color: "darkorange",
      width: 0.5
    }
  };

  function updateBufferDisplay(distanceStr) {
    var graphics = bufferCache[distanceStr];
    if (!graphics || graphics.length === 0) return;

    BufferLayer.removeAll();
    BufferLayer.addMany(graphics);
    BufferLayer.title = "Bus Stop Buffer (" + distanceStr + " mi)";
  }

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
        query.outFields = ["FID"];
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

      var polys025 = geometryEngine.geodesicBuffer(allGeometries, 0.25, "miles", false);
      var polys05 = geometryEngine.geodesicBuffer(allGeometries, 0.5, "miles", false);

      bufferCache["0.25"] = polys025.map(function(poly) {
        return new Graphic({ geometry: poly, symbol: bufferSymbol });
      });

      bufferCache["0.5"] = polys05.map(function(poly) {
        return new Graphic({ geometry: poly, symbol: bufferSymbol });
      });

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
