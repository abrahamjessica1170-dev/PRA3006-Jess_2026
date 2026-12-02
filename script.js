// ============================================================
// script.js
// Sends SPARQL queries to Wikidata, draws a Venn diagram of the
// results with D3, and shows the pathways of a clicked gene.
// ============================================================


// ---------- 1. Where to send the queries (the SPARQL endpoint) ----------
const endpoint = "https://query.wikidata.org/sparql";


// ---------- 2. The SPARQL queries ----------

// Venn diagram: all human genes linked to the breast cancer group
const breastGenesQuery = `
SELECT DISTINCT ?gene ?geneLabel WHERE {
  VALUES ?name { "breast cancer"@en "breast carcinoma"@en }
  ?disease rdfs:label ?name .
  { ?disease wdt:P2293 ?gene } UNION { ?gene wdt:P2293 ?disease }
  ?gene wdt:P703 wd:Q15978631 .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
`;

// Venn diagram: all human genes linked to the ovarian cancer group
const ovarianGenesQuery = `
SELECT DISTINCT ?gene ?geneLabel WHERE {
  VALUES ?name { "ovarian cancer"@en "ovarian neoplasm"@en "ovarian carcinoma"@en }
  ?disease rdfs:label ?name .
  { ?disease wdt:P2293 ?gene } UNION { ?gene wdt:P2293 ?disease }
  ?gene wdt:P703 wd:Q15978631 .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
`;

// Pathways of ONE gene. GENE_ID is a placeholder: when a gene is clicked,
// showPathways() replaces it with that gene's Wikidata address.
// (wdt:P527 = "has part": the pathway has this gene as a part)
const genePathwaysQuery = `
SELECT DISTINCT ?pathway ?pathwayLabel WHERE {
  ?pathway wdt:P527 <GENE_ID> .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY ?pathwayLabel
`;


// ---------- 3. Send any query and return the result rows ----------
async function runQuery(sparql) {
  // build the web address: endpoint + query (made URL-safe) + ask for JSON
  const url = endpoint + "?query=" + encodeURIComponent(sparql) + "&format=json";

  const response = await fetch(url);        // send the request, wait for the reply

  // if Wikidata answered with an error (e.g. 429 = too many requests), stop with a clear message
  if (!response.ok) {
    throw new Error("Wikidata answered with status " + response.status);
  }

  const data = await response.json();       // turn the reply into a JavaScript object
  return data.results.bindings;             // the list of result rows
}


// ============================================================
// VENN DIAGRAM
// ============================================================

// ---------- Venn: turn result rows into a Map (gene ID -> gene name) ----------
// A Map is like a Python dictionary. We use the Wikidata ID as the key
// because IDs are unique (names might not be).
function rowsToGeneMap(rows) {
  const genes = new Map();

  for (const row of rows) {
    genes.set(row.gene.value, row.geneLabel.value);
  }

  return genes;
}


// ---------- Venn: sort genes alphabetically by name ----------
// .sort() calls this with two genes, a and b.
// localeCompare gives a negative number if a comes first, positive if b comes first.
function byName(a, b) {
  return a.name.localeCompare(b.name);
}


// ---------- Venn: sort the genes into the three Venn groups ----------
function compareGenes(breast, ovarian) {
  const onlyBreast  = [];
  const shared      = [];
  const onlyOvarian = [];

  // Every breast gene is either shared or only-breast
  for (const [id, name] of breast) {
    if (ovarian.has(id)) {
      shared.push({ id: id, name: name });
    } else {
      onlyBreast.push({ id: id, name: name });
    }
  }

  // Ovarian genes that are NOT breast genes are only-ovarian.
  // (Shared genes were already added by the first loop.)
  for (const [id, name] of ovarian) {
    if (!breast.has(id)) {
      onlyOvarian.push({ id: id, name: name });
    }
  }

  onlyBreast.sort(byName);
  shared.sort(byName);
  onlyOvarian.sort(byName);

  // A function returns ONE thing, so we bundle the three lists in one object
  return { onlyBreast: onlyBreast, shared: shared, onlyOvarian: onlyOvarian };
}


// ---------- Venn: draw the diagram with D3 ----------
// D3 (loaded in index.html) creates the SVG shapes inside <svg id="venn">.
// groups = the result of compareGenes: { onlyBreast, shared, onlyOvarian }
function drawVenn(groups) {
  // 1. select the empty SVG canvas from index.html
  const svg = d3.select("#venn");

  // 2. DATA for the two circles: one object per circle
  const circles = [
    { id: "region-breast",  cx: 200, title: "Breast cancer",  titleX: 150 },
    { id: "region-ovarian", cx: 320, title: "Ovarian cancer", titleX: 370 }
  ];

  // 3. CIRCLES: D3 makes one <circle> for each object in the data ("data join")
  svg.selectAll("circle")
    .data(circles)
    .join("circle")
      .attr("id", d => d.id)            // d = the data object for this circle
      .attr("class", "region")
      .attr("cx", d => d.cx)
      .attr("cy", 165)
      .attr("r", 120);

  // 4. OVERLAP: one <path>, added last so it sits on top and catches clicks
  svg.append("path")
    .attr("id", "region-shared")
    .attr("class", "region")
    .attr("d", "M 260 61.08 A 120 120 0 0 1 260 268.92 A 120 120 0 0 1 260 61.08 Z");

  // 5. TITLES above the circles: one <text> per circle object
  svg.selectAll(".venn-title")
    .data(circles)
    .join("text")
      .attr("class", "venn-title")
      .attr("x", d => d.titleX)
      .attr("y", 30)
      .text(d => d.title);

  // 6. NUMBERS from the query results: one <text> per region
  const counts = [
    { x: 140, value: groups.onlyBreast.length },
    { x: 260, value: groups.shared.length },
    { x: 380, value: groups.onlyOvarian.length }
  ];

  svg.selectAll(".venn-number")
    .data(counts)
    .join("text")
      .attr("class", "venn-number")
      .attr("x", d => d.x)
      .attr("y", 177)
      .text(d => d.value);
}


// ---------- Venn: show one group's genes as clickable "chips" ----------
function showGeneList(title, genes) {
  const box = document.getElementById("venn-details");
  box.innerHTML = "";                          // remove the previous list

  // heading, e.g. "Shared by both cancers (6 genes)"
  const heading = document.createElement("h3");
  heading.textContent = title + " (" + genes.length + " genes)";
  box.appendChild(heading);

  // one button ("chip") per gene; clicking it shows the gene's pathways
  const list = document.createElement("div");
  list.className = "gene-chips";

  for (const gene of genes) {
    const chip = document.createElement("button");
    chip.textContent = gene.name;

    // when this chip is clicked, show the pathways of THIS gene
    chip.addEventListener("click", function () {
      showPathways(gene);
    });

    list.appendChild(chip);
  }

  box.appendChild(list);
}


// ---------- Venn: highlight one region and show its genes ----------
function selectRegion(regionId, title, genes) {
  // 1. remove the highlight from all three shapes
  const allRegions = document.querySelectorAll(".region");
  for (const region of allRegions) {
    region.classList.remove("selected");
  }

  // 2. highlight the chosen shape (CSS rule .region.selected makes it darker)
  document.getElementById(regionId).classList.add("selected");

  // 3. show its genes underneath
  showGeneList(title, genes);
}


// ---------- Venn: make one shape clickable ----------
// addEventListener = "when this element is clicked, run this function"
function makeClickable(regionId, title, genes) {
  const region = document.getElementById(regionId);

  region.addEventListener("click", function () {
    selectRegion(regionId, title, genes);
  });
}


// ---------- Venn: load and build the whole diagram ----------
//   1. GET     the two gene lists
//   2. COMPARE them -> only breast / shared / only ovarian
//   3. DRAW    the Venn diagram with D3
//   4. LISTEN  for clicks on each region
async function loadVenn() {
  const status = document.getElementById("venn-status");

  try {
    // 1. GET the two gene lists
    const breastRows  = await runQuery(breastGenesQuery);
    const ovarianRows = await runQuery(ovarianGenesQuery);

    // 2. COMPARE them
    const breast  = rowsToGeneMap(breastRows);
    const ovarian = rowsToGeneMap(ovarianRows);
    const groups  = compareGenes(breast, ovarian);

    // 3. DRAW the Venn diagram with D3 (must happen BEFORE makeClickable,
    //    because a shape can only be made clickable once it exists)
    drawVenn(groups);

    status.textContent = breast.size + " breast cancer genes and " +
                         ovarian.size + " ovarian cancer genes found.";

    // 4. LISTEN for clicks on each region
    makeClickable("region-breast",  "Only in breast cancer",  groups.onlyBreast);
    makeClickable("region-shared",  "Shared by both cancers", groups.shared);
    makeClickable("region-ovarian", "Only in ovarian cancer", groups.onlyOvarian);

    // start with the shared genes selected
    selectRegion("region-shared", "Shared by both cancers", groups.shared);

  } catch (error) {
    status.textContent = "Error: " + error.message;
    console.error(error);
  }
}


// ============================================================
// PATHWAYS OF ONE GENE
// ============================================================

// ---------- Show the pathways of the clicked gene ----------
// gene = one gene object from the Venn diagram, e.g. { id: "http://...Q227339", name: "BRCA1" }
async function showPathways(gene) {
  const box = document.getElementById("pathway-details");
  box.innerHTML = "";                          // remove the previous gene's pathways

  // heading first, so the user sees something while Wikidata answers
  const heading = document.createElement("h3");
  heading.textContent = "Loading pathways for " + gene.name + "...";
  box.appendChild(heading);

  try {
    // 1. GET: put this gene's ID into the query, then send it
    const query = genePathwaysQuery.replace("GENE_ID", gene.id);
    const rows  = await runQuery(query);

    // 2. SHOW: heading with the number of pathways
    heading.textContent = gene.name + " is part of " + rows.length + " pathways";

    // link to the gene's own Wikidata page
    const geneLink = document.createElement("a");
    geneLink.href = gene.id;
    geneLink.textContent = "Open " + gene.name + " on Wikidata";
    geneLink.target = "_blank";
    box.appendChild(geneLink);

    // a list with one item per pathway, each linking to Wikidata
    const list = document.createElement("ul");

    for (const row of rows) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = row.pathway.value;
      link.textContent = row.pathwayLabel.value;
      link.target = "_blank";
      item.appendChild(link);
      list.appendChild(item);
    }

    box.appendChild(list);

  } catch (error) {
    heading.textContent = "Error: " + error.message;
    console.error(error);
  }
}


// ============================================================
// START
// ============================================================
loadVenn();