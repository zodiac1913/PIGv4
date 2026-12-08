
//~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!! J.J. !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
/**
 * Functions for columns of ccAdvancedReports.js
 */

import { openReportingConfigModal, queryInteractiveButtons } from "../../smlReportingShared.js";
import { jmlToHtml } from "../../smlReportingUtils.js";

    /** Resolves selectable metadata from the page's server-configured allowlist, never saved reports or result rows. */
    export function getReportColumnProperties(report){
        const allowedNames=(report.columnPropertiesString || "").split(",").map(name=>name.trim()).filter(Boolean);
        const properties=report.modelProperties || [];
        const allowedListFields=report.security?.allowedListFields;
        const columns=allowedNames
            .filter(name=>!allowedListFields?.length || allowedListFields.includes(name))
            .map(name=>properties.find(property=>property.name===name))
            .filter(property=>property);
        if(!columns.length){
            throw new Error("Report column configuration is missing authorized column metadata. Reload the page or contact support.");
        }
        return columns;
    }

    //==============================================BUILDERS===================================================

    /**
     * Generates and Opens the Add Columns Tool (modal)
     *
     * @memberof ccAdvancedReports
     */
    export async function addColumns(){
        let ccas=this;
        let columnProperties=getReportColumnProperties(ccas.ccr.originalReport);
        await openReportingConfigModal({
            id: ccas.ccr.id + "ColumnAddTool",
            dialogSize: "25",
            titleText: "Add Column Tool",
            bodyJML: {i: ccas.ccr.id + "ColumnAddToolBody"
                        ,c: "modal-body text-start fs-5"
                        ,b: [{i: ccas.ccr.id + "ColumnAddToolBodyContainer"}]},
            footerJML: {i: "ModalFooter",c: "modal-footer text-center small p-2"
                        ,b: [{i: ccas.ccr.id + "ColumnAddToolFooterContainer"}]}
            ,hasOverlay: true
            ,closeOnBackgroundClick: false
        });
        let modalBody=document.querySelector("#" + ccas.ccr.id + "ColumnAddToolBodyContainer");
        let columnTools={i: ccas.ccr.id + "ColumnSelectContainer",c:"container-fluid",b:[]};
        ccas.ccr.upgradeButtons(modalBody.closest(".modal") || modalBody);
        let colHeaderBtnsRow={c:"d-flex flex-wrap gap-2 sticky-top",b:[
            {n:"button",i:ccas.ccr.id + "ColumnSelectContBtnToolAllNone",type:"button"
            ,c:"btn btn-sm btn-success",t:"Select All"
            ,"data-icon":"bi bi-check2-all"
            ,alab:"Select all available columns" 
            ,ttl:"Select all available columns"},
            {n:"button",i:ccas.ccr.id + "ColumnSelectContBtnToolAccept",type:"button"
                ,c:"btn btn-sm btn-primary",t:"Accept"
                ,"data-icon":"bi bi-check-lg"
                ,alab:"Accept all selected"
                ,ttl:"Accept all selected"},
        ]};
        columnTools.b.push(colHeaderBtnsRow);
        modalBody.insertAdjacentHTML("beforeend",jmlToHtml(columnTools));
        let columnSelectContainer=document.querySelector("#" + ccas.ccr.id + "ColumnSelectContainer");
        let columnsSelectedListDiv=document.querySelector("#" + ccas.ccr.id + "ColumnsSelectedListDiv");
        let columnsUsed=Array.from(columnsSelectedListDiv.querySelectorAll("div[data-column='true']")).map(c=>c.dataset.property);
        ccas.reportColumns=columnProperties.map(property=>property.name);
        for(const prop of columnProperties){
            if(!columnsUsed.includes(prop.name)){
                let columnToolRow={i:ccas.ccr.id + "ColumnAddToolRow" + prop.name,c:"row mt-1",b:[]}
                let columnToolCol1={n:"button",type:"button"
                                        ,i:ccas.ccr.id + "ColumnAddToolRowCol" + prop.name
                                        ,c:"btn btn-light btn-sm"
                                        ,"data-property":prop.name
                                        ,ttl: prop.name + " not selected"
                                        ,alab: "Select " + prop.name + "(select properties you want to be on the report)"
                                        ,t:prop.name
                                    }
                columnToolRow.b.push(columnToolCol1);
                columnSelectContainer.insertAdjacentHTML("beforeend",jmlToHtml(columnToolRow));
                ccas.ccr.upgradeButtons(columnSelectContainer);
                //Select default
                document.querySelector("#" + ccas.ccr.id + "ColumnAddToolRowCol" + prop.name).addEventListener("click",async (e)=> {
                    ccas.columnSelect(e);
                })
            }
        }
        let defaultColumns=ccas.ccr.originalReport?.query?.displayColumns;
        if(!defaultColumns?.length) defaultColumns=ccas.ccr.originalReport.columns || [];
        // Already-added or unavailable columns have no choice in this dialog.
        for(let button of queryInteractiveButtons(columnSelectContainer, "button[data-property], sml-reporting-button[data-property]")){
            if(defaultColumns.some(col=>col.fieldName===button.dataset.property)) button.click();
        }
        await ccas.wireAddColumnTool();
    }
    //==============================================BUILDERS END===============================================

    //==============================================WIRES======================================================


    /**
     * Wires functions to the Add Column Tool
     *
     * @memberof ccAdvancedReports
     */
    export function wireAddColumnTool(){
        let ccas=this;
        let modalColumnAddTool=document.querySelector("#" + ccas.ccr.id + "ColumnAddTool");
        let allOrNoneBtn=document.querySelector("#" + ccas.ccr.id + "ColumnSelectContBtnToolAllNone");
        let acceptChoicesBtn=document.querySelector("#" + ccas.ccr.id + "ColumnSelectContBtnToolAccept");


        allOrNoneBtn.addEventListener("click",async ()=>{
            let columnSelects=queryInteractiveButtons(document.querySelector("#" + ccas.ccr.id + "ColumnSelectContainer"), "button[data-property], sml-reporting-button[data-property]");
            if(allOrNoneBtn.classList.contains("btn-success")){
                allOrNoneBtn.classList.remove("btn-success");
                allOrNoneBtn.classList.add("btn-danger");
                allOrNoneBtn.dataset.text="Select None";
                allOrNoneBtn.dataset.icon="bi bi-square";
                allOrNoneBtn.title="UnSelect all available columns";
                allOrNoneBtn.setAttribute("aria-label","UnSelect all available columns");
                columnSelects.forEach(c=>{c.classList.remove("btn-light"); c.classList.add("btn-dark");});
            }else{
                allOrNoneBtn.classList.remove("btn-danger");
                allOrNoneBtn.classList.add("btn-success");
                allOrNoneBtn.dataset.text="Select All";
                allOrNoneBtn.dataset.icon="bi bi-check2-all";
                allOrNoneBtn.title="Select all available columns";
                allOrNoneBtn.setAttribute("aria-label","Select all available columns");
                columnSelects.forEach(c=>{c.classList.remove("btn-dark"); c.classList.add("btn-light");});
            }
        });        

        acceptChoicesBtn.addEventListener("click",()=>{
            let columnSelectContainer=document.querySelector("#" + ccas.ccr.id + "ColumnSelectContainer");
            let selected=Array.from(columnSelectContainer.querySelectorAll(".btn-dark"));
            modalColumnAddTool.closeForConfig();
            ccas.makeReportColumns(selected);
        });
    }

    //==============================================WIRES END==================================================

    //==============================================FUNCTIONS==================================================


    /**
     * handles column selections for the add columns tool
     *
     * @param {*} e
     * @memberof ccAdvancedReports
     */
    export function columnSelect(e){
        let ccas=this;
        let col=e.currentTarget;
        let propName=col.dataset.property;
        if(col.classList.contains("btn-dark")){
            col.classList.remove("btn-dark");
            col.classList.add("btn-light");
            col.title=propName + " not selected";
        }else{
            col.classList.remove("btn-light");
            col.classList.add("btn-dark");
            col.title=propName + " selected";
        }
    }
        /**
     * Handles column sorting selection for the add report columns
     *
     * @param {*} e
     * @memberof ccAdvancedReports
     */
        export function columnSortSelect(e){
            let ccas=this;
            let sortColIco=e.currentTarget;
            let propName=sortColIco.dataset.property;
            let col=ccas.reportBuilder.columns.find(c=>c.name==propName);
            col.sortDirection=sortColIco.dataset.sortDirection;
            let currSortCols=ccas.reportBuilder.columns.filter(f=>f.sortDirection!="");
            let currSortHasOrdinal=currSortCols.filter(f=>f.sortOrdinal !== null && f.sortOrdinal !== undefined && f.sortOrdinal >= 0);
            let sortSort=currSortHasOrdinal.sort((a,b)=>a.sortOrdinal-b.sortOrdinal).map(m=>m.name);

            if(!sortSort.includes(propName))sortSort.push(propName);
            for(let cc of ccas.reportBuilder.columns){
                if(cc.sortOrdinal===null || cc.sortOrdinal===undefined) cc.sortOrdinal=-1;
                if(sortSort.includes(cc.name)){
                    cc.sortOrdinal=sortSort.findIndex(f=>f==cc.name);
                }else{
                    cc.sortOrdinal=-1;
                }
            }
            ccas.renderColumnsStructure();      
        }
    
    /**
     * Handles column movement for the add report columns
     *
     * @param {*} e
     * @memberof ccAdvancedReports
     */
    export function columnMoveSelect(e){
        let ccas=this;
        let moveColIco=e.currentTarget;
        let propName=moveColIco.dataset.property;
        let dropBtn=moveColIco;//document.querySelector("#" + ccas.ccr.id + "colDivMoveDrop" + propName);
        let columnEle=dropBtn.parentElement.parentElement;
        let columnsSelectedListDiv=document.querySelector("#" + ccas.ccr.id + "ColumnsSelectedListDiv");
        let columnsArr=Array.from(columnsSelectedListDiv.children);
        let columnNum=columnsArr.findIndex(c=>c.dataset.property==propName);

        switch(moveColIco.dataset.move){
            case "begin":
                //columnsSelectedListDiv.insertAdjacentElement("afterbegin",column);
                ccas.moveItem(ccas.reportBuilder.columns,columnNum,0);
                break;
            case "back":
                //column.previousSibling.insertAdjacentElement("beforebegin",column);
                let toBck=columnNum===0?columnsArr.length-1:columnNum-1;
                ccas.moveItem(ccas.reportBuilder.columns,columnNum,toBck);
                break;
            case "next":
                let toFwd=(columnNum===(columnsArr.length-1))?0:columnNum+1;
                ccas.moveItem(ccas.reportBuilder.columns,columnNum,toFwd);
                break;
            default:
                //move to end
                ccas.moveItem(ccas.reportBuilder.columns,columnNum,columnsArr.length-1);
                break;
        }
        ccas.renderColumnsStructure(); 
    }

    export function moveItem(arr, from, to) {
        arr=arr.splice(to, 0, arr.splice(from, 1)[0]);
        return arr;
    }

    export function makeReportColumns(selected){
        let ccas=this;
        let properties=getReportColumnProperties(ccas.ccr.originalReport);
        for(const sc of selected){
            let metadata=properties.find(p=>p.name===sc.dataset.property);
            if(!metadata) throw new Error("Selected report column is not authorized: " + sc.dataset.property);
            let property={...metadata};
            if(ccas.reportBuilder.columns.map(m=>m.name).includes(property.name)) continue;
            ccas.reportBuilder.columns.push(property);
            let configuredColumn=ccas.ccr.originalReport.query?.displayColumns?.find(c=>c.fieldName===property.name);
            if(configuredColumn){
                property.sortDirection=configuredColumn.sortDirection || "";
                property.sortOrdinal=configuredColumn.sortOrdinal ?? -1;
            }
            
        }
        ccas.renderColumnsStructure();
    }



    export function renderColumnsStructure(){
        let ccas=this;
        let columnsSelectedListDiv=document.querySelector("#" + ccas.ccr.id + "ColumnsSelectedListDiv");
        const focusedControl=columnsSelectedListDiv.contains(document.activeElement) ? document.activeElement.id : null;
        columnsSelectedListDiv.innerHTML="";
        let colCount=0;
        for(const sc of ccas.reportBuilder.columns){
            if(!sc.name) sc.name=sc.fieldName;
            if(!sc.label) sc.label=sc.title;
            if(!sc.sortDirection) sc.sortDirection="";
            let sortClass=sc.sortDirection===""?"bi bi-arrow-down-up":(sc.sortDirection==="ASC"
                                    ?"bi bi-sort-down-alt":"bi bi-sort-down");
            const columnLabel=sc.label || sc.name;
            const position=`${columnLabel}, column ${colCount+1} of ${ccas.reportBuilder.columns.length}`;
            const guidance="Use Tab to reach the column controls and Enter or Space to activate them. Move controls change the left-to-right report column order.";
            let sortTitle=`${columnLabel}: ${sc.sortDirection===""?"not sorted":(sc.sortDirection==="ASC"
                                    ?"sorted ascending":"sorted descending")}. Choose sorting`;
            const control=(suffix,icon,action,help,extra={})=>({
                n:"sml-reporting-button",type:"button",
                i:ccas.ccr.id + suffix + sc.name,
                c:"btn btn-sm btn-lightgrey border border-1",
                ttl:`${columnLabel}: ${action}`,
                alab:`${position}. ${help} Activate with Enter or Space.`,
                "data-icon":icon,"data-icon-only":"true","data-text":`${columnLabel}: ${action}`,
                "data-property":sc.name,...extra
            });
            let column={i:ccas.ccr.id + "colDiv" + sc.name
                        ,role:"group",ttl:`${position}. Move, sort, or remove this column.`,
                        alab:`${position}. ${guidance}`
                        ,"data-property":sc.name
                        ,"data-column":"true"
                        ,"data-sort-ordinal":((sc.sortOrdinal === null || sc.sortOrdinal === undefined) ? -1 : sc.sortOrdinal)
                        ,c:"d-flex flex-column rounded-3 border border-1 border-dark p-1 text-nowrap"
                        //,s:"min-height: 40px;max-height: 40px;"
                        ,b:[
                {i:ccas.ccr.id + "colDivName" + sc.name +"DivTop",c:"m-1 p-1 shadow-lg shadow-dark"
                    ,"data-sort-direction":"",b:[
                    {i:ccas.ccr.id + "colDivName" + sc.name,c:"bg-lightgrey text-center",t:sc.label},
                ]},
                {i:ccas.ccr.id + "colDivSort" + sc.name,role:"group",alab:`Controls for ${columnLabel}`,c:"d-flex flex-justify-center m-0 p-0",b:[
                    {...control("colDivMoveUL","bi bi-skip-backward-fill","Move to the beginning","Move this column to the first position."),i:ccas.ccr.id+"colDivMoveUL"+sc.name+"Begin","data-move":"begin",c:"btn btn-sm btn-lightgrey border border-1 col-move-btn"}
                    ,{...control("colDivMoveUL","bi bi-skip-start-fill","Move back one position","Move this column one position left; the first column wraps to the end."),i:ccas.ccr.id+"colDivMoveUL"+sc.name+"Back","data-move":"back",c:"btn btn-sm btn-lightgrey border border-1 col-move-btn"}
                    ,{n:"sml-reporting-button", type:"button",i: ccas.ccr.id + "colDivSortDrop" + sc.name,
                        c:"btn btn-lightgrey border border-1 border-secondary p-1","data-bs-toggle": "dropdown","aria-expanded": false,
                        alab:`${position}. ${sortTitle}. Open the sorting menu with Enter or Space, then use arrow keys to choose an option and Enter to apply it.`,
                        s:"min-width:26px;",
                        title: sortTitle,"data-icon":sortClass,"data-icon-only":"true","data-text":sortTitle},
                    {n:"ul",i: ccas.ccr.id + "colDivSortUL" + sc.name,c:"dropdown-menu mx-1 px-1",s:"min-width:26px;",b:[
                        {n:"li",b:[control("colDivSortUL","bi bi-arrow-down-up","Remove sorting","Do not sort report rows by this column.",{i:ccas.ccr.id+"colDivSortUL"+sc.name+"SortNone",c:"dropdown-item","data-sort-direction":""})]}
                        ,{n:"li",b:[control("colDivSortUL","bi bi-sort-down-alt","Sort ascending","Sort report rows by this column in ascending order.",{i:ccas.ccr.id+"colDivSortUL"+sc.name+"SortAsc",c:"dropdown-item","data-sort-direction":"ASC"})]}
                        ,{n:"li",b:[control("colDivSortUL","bi bi-sort-down","Sort descending","Sort report rows by this column in descending order.",{i:ccas.ccr.id+"colDivSortUL"+sc.name+"SortDesc",c:"dropdown-item","data-sort-direction":"DESC"})]}
                    ]}
                    ,{...control("colDivMoveUL","bi bi-skip-end-fill","Move forward one position","Move this column one position right; the last column wraps to the beginning."),i:ccas.ccr.id+"colDivMoveUL"+sc.name+"Next","data-move":"next",c:"btn btn-sm btn-lightgrey border border-1 col-move-btn"}
                    ,{...control("colDivMoveUL","bi bi-skip-forward-fill","Move to the end","Move this column to the last position."),i:ccas.ccr.id+"colDivMoveUL"+sc.name+"Last","data-move":"last",c:"btn btn-sm btn-lightgrey border border-1 col-move-btn"}
                    ,control("colCanIt","bi bi-x-lg","Remove column","Remove this column from the report, not from the source data.",{c:"btn btn-sm btn-secondary border border-1 border-dark p-0"})
                ]},
            ]}
            columnsSelectedListDiv.insertAdjacentHTML("beforeend",jmlToHtml(column));
            document.querySelector("#" + ccas.ccr.id + "colDivSortUL" + sc.name)
                .querySelectorAll("[data-property]")
                .forEach((button)=>button.addEventListener("click",async (e)=>{
                    ccas.columnSortSelect(e);
                }));
            document.querySelector("#" + ccas.ccr.id + "colCanIt" + sc.name).addEventListener("click",async (e)=>{
                let col=e.currentTarget;
                let column=col.closest("[data-column='true']");
                let removeItem=ccas.reportBuilder.columns.findIndex(c=>c.name==column.dataset.property);
                ccas.reportBuilder.columns.splice(removeItem, 1);
                ccas.renderColumnsStructure(); 
            })
            colCount++;
        }
        columnsSelectedListDiv.querySelectorAll(".col-move-btn").forEach((button)=>button.addEventListener("click",async (e)=>{
            ccas.columnMoveSelect(e);
        }));
        // Rebuilding columns must not strand keyboard users on the page body.
        if(focusedControl){
            const previousControl=document.getElementById(focusedControl);
            const sortMenu=previousControl?.closest(".dropdown-menu");
            const focusTarget=sortMenu
                ? document.getElementById(sortMenu.id.replace("colDivSortUL","colDivSortDrop"))
                : previousControl || columnsSelectedListDiv.querySelector(".col-move-btn");
            focusTarget?.focus();
        }
    }




    //==============================================FUNCTIONS END==============================================




    

//~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!! S.D.G !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^