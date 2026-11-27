
// ---------- 1. Where to send the queries (the SPARQL endpoint) ----------
const endpoint = "https://query.wikidata.org/sparql";


// ---------- 2. The SPARQL queries ----------

// Genes shared by breast and ovarian cancer (query 06)
const sharedGenesQuery = `
SELECT DISTINCT ?gene ?geneLabel WHERE {
  VALUES ?bcName { "breast cancer"@en "breast carcinoma"@en }
  VALUES ?ovName { "ovarian cancer"@en "ovarian neoplasm"@en "ovarian carcinoma"@en }
  ?bc rdfs:label ?bcName .
  ?ov rdfs:label ?ovName .
  { ?bc wdt:P2293 ?gene } UNION { ?gene wdt:P2293 ?bc }
  { ?ov wdt:P2293 ?gene } UNION { ?gene wdt:P2293 ?ov }
  ?gene wdt:P703 wd:Q15978631 .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY ?geneLabel
`;

//Pathway of one gene
const genePathwaysQuery =`
SELECT DISTINCT ?pathway ?pathwayLabel WHERE {
  ?pathway wdt:P527 <GENE_ID> .
  SERVICE wikibase:label {bd:serviceParam wikibase:language "en".}
}
ORDER BY ?pathwayLabel
`;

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


// ---------- 3. Send any query and return the result rows ----------
async function runQuery(sparql) {
  // build the web address: endpoint + query (made URL-safe) + ask for JSON
  const url = endpoint + "?query=" + encodeURIComponent(sparql) + "&format=json";

  const response = await fetch(url);        // send the request, wait for the reply

  // if Wikidata answered with an error (e.g. timeout), stop with a clear message
  if (!response.ok) {
    throw new Error("Wikidata answered with status " + response.status);
  }

  const data = await response.json();       // turn the reply into a JavaScript object
  return data.results.bindings;             // the list of result rows
}


// ---------- 4. Turn rows into table rows on the page ----------
function showGeneTable(rows) {
  const tableBody = document.getElementById("gene-table-body");

  for (const row of rows) {
    const tr = document.createElement("tr");

    // Column 1: gene name
    const nameCell = document.createElement("td");
    nameCell.textContent = row.geneLabel.value;

    // Column 2: clickable Wikidata ID
    const linkCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = row.gene.value;                        // where the link goes
    link.textContent = row.gene.value.split("/").pop(); // what the link shows (Q-number)
    link.target = "_blank";                            // open in new tab
    linkCell.appendChild(link);

    tr.appendChild(nameCell);
    tr.appendChild(linkCell);
    tableBody.appendChild(tr);
  }

  document.getElementById("status").textContent =
    rows.length + " shared genes found.";
}


// ============================================================
// VENN DIAGRAM
// ============================================================

// ---------- Venn: Turn result rows into a Map: gene ID -> gene name ----------
// A Map is like a Python dictionary. We use the Wikidata ID as the key
// because IDs are unique (names might not be).
function rowsToGeneMap(rows) {
  const genes = new Map();

  for (const row of rows) {
    genes.set(row.gene.value, row.geneLabel.value);
  }

  return genes;
}


// ---------- Venn: Sort genes alphabetically by name ----------
// .sort() calls this with two genes, a and b.
// localeCompare gives a negative number if a comes first, positive if b comes first.
function byName(a, b) {
  return a.name.localeCompare(b.name);
}


// ---------- Venn: Sort the genes into the three Venn groups ----------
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

//Venn: show one groups genes 
function showGeneList(title, genes) {
  const box = document.getElementById("venn-details");
  box.innerHTML= "";

  //  Shared by both genes
  const heading = document.createElement("h3");
  heading.textContent = title + " (" + genes.length + " genes)";
  box.appendChild(heading)

  //one button per gene 
  const list = document.createElement("div");
  list.className= "gene-chips";

  for (const gene of genes) {
    const chip = document.createElement("button");
    chip.textContent = gene.name;

    // when chip clicked , show pathway of gene 
    chip.addEventListener("click", function () {
      showPathways(gene);
    });
    list.appendChild(chip);
  }
  box.appendChild(list);
}

// ---------- Venn: Highlight one region and show its genes ----------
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


// ---------- Venn: Make one shape clickable ----------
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
//   3. DRAW    the numbers in the circles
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

    console.log("Groups:", groups);     // inspect the three lists in the Console (F12)

    // 3. DRAW the numbers in the circles (this replaces the "…")
    document.getElementById("count-breast").textContent  = groups.onlyBreast.length;
    document.getElementById("count-shared").textContent  = groups.shared.length;
    document.getElementById("count-ovarian").textContent = groups.onlyOvarian.length;

    status.textContent = breast.size + " breast cancer genes and " +
                         ovarian.size + " ovarian cancer genes found. ";

    // 4. LISTEN for clicks on each region
    makeClickable("region-breast",  "Only in breast cancer ",  groups.onlyBreast);
    makeClickable("region-shared",  "Shared by both cancers ", groups.shared);
    makeClickable("region-ovarian", "Only in ovarian cancer ", groups.onlyOvarian);

    // start with the shared genes selected
    selectRegion("region-shared", "Shared by both cancers ", groups.shared);

  } catch (error) {
    status.textContent = "Error: " + error.message;
    console.error(error);
  }
}


// show pathways of clicked gene 
async function showPathways(gene) {
  const box = document.getElementById("pathway-details");
  box.innerHTML = "";
  //heading first
  const heading = document.createElement("h3");
  heading.textContent = "Loading pathways for " + gene.name + "...";
  box.appendChild(heading);

  try {
    const query = genePathwaysQuery.replace("GENE_ID, gene.id");
    const rows = await runQuery(query);
    // show heading with numbeer of pathways 
    const geneLink = document.createElement("a");
    geneLink.href = gene.id;
    geneLink.textContent = "Open" + gene.name + "on Wikidata";
    geneLink.target = "blank";
    box.appendChild(geneLink);

    //list with 1 item per pathway 
    const list = document.createElement ("ul");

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
    heading.textContent = "Error:" + error.message;
    console.error(error);
  }
}
loadVenn();